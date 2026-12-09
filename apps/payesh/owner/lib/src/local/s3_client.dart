import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:payesh_core/io.dart';
import 'package:payesh_secure/payesh_secure.dart';

import '../monitor/net_meter.dart';
import '../net/direct_route.dart';
import '../net/resilience.dart';
import 'trust_bundle.dart';

/// تنظیمات دیتابیس (فضای ابری سازگار با S3، مثل بک‌بلیز B2 / AWS S3) که مالک داخل برنامه وارد می‌کند.
/// کل رکورد (از جمله Secret Key) فقط در انبار امن سیستم‌عامل نگه داشته می‌شود.
abstract final class S3Keys {
  static const String settings = 'owner.s3.settings';
}

const String _emptySha256 =
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

final RegExp _hostRe = RegExp(
  r'^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$',
);

bool _isLoopback(String host) =>
    host == '127.0.0.1' || host == 'localhost' || host == '::1';

/// `s3.us-east-005.backblazeb2.com` یا `https://s3.us-east-005.backblazeb2.com[/]` ⇒
/// `https://host[:port]`. فقط https (http فقط برای loopback و آزمون)، بدون مسیر/پرس‌وجو.
Uri? normalizeS3Endpoint(String? input) {
  var s = (input ?? '').trim();
  if (s.isEmpty) return null;
  if (!s.contains('://')) s = 'https://$s';
  final Uri u;
  try {
    u = Uri.parse(s);
  } on FormatException {
    return null;
  }
  final host = u.host.toLowerCase();
  if (host.isEmpty || u.userInfo.isNotEmpty) return null;
  if (u.hasQuery || u.hasFragment) return null;
  if (u.path.isNotEmpty && u.path != '/') return null;
  if (u.scheme == 'http') {
    if (!_isLoopback(host)) return null;
  } else if (u.scheme != 'https') {
    return null;
  }
  if (!_isLoopback(host) && !_hostRe.hasMatch(host)) return null;
  return Uri(scheme: u.scheme, host: host, port: u.hasPort ? u.port : null);
}

String endpointText(Uri u) =>
    u.hasPort ? '${u.scheme}://${u.host}:${u.port}' : '${u.scheme}://${u.host}';

/// ناحیهٔ امضا: `s3.<region>.backblazeb2.com` ⇒ `<region>`؛ `s3.<region>.amazonaws.com` ⇒ `<region>`؛ در غیر این صورت `us-east-1`.
String regionFor(Uri endpoint) {
  final m = RegExp(r'^s3\.([a-z0-9-]+)\.backblazeb2\.com$')
      .firstMatch(endpoint.host);
  if (m != null) return m.group(1)!;
  final m2 = RegExp(r'^s3\.([a-z0-9-]+)\.amazonaws\.com$')
      .firstMatch(endpoint.host);
  if (m2 != null) return m2.group(1)!;
  // قدیمی: آروان (برای سازگاری با تنظیمات قبلی)
  final m3 = RegExp(r'^s3\.([a-z0-9-]+)\.arvanstorage\.(ir|com)$')
      .firstMatch(endpoint.host);
  return m3?.group(1) ?? 'us-east-1';
}

/// آدرس‌های جایگزینِ همان فضای ذخیره‌سازی: برای بک‌بلیز و AWS، دامنه‌های جایگزین و ناحیهٔ پیش‌فرض.
/// اگر آدرس تنظیم‌شده موقتاً در دسترس نبود (DNS، مسیر شبکه، گواهی)، همین‌ها
/// امتحان می‌شوند — کاربر لازم نیست آدرس را دستی عوض کند.
List<Uri> s3EndpointAlternates(Uri endpoint) {
  // بک‌بلیز B2
  final m = RegExp(r'^s3\.([a-z0-9-]+)\.backblazeb2\.com$')
      .firstMatch(endpoint.host);
  if (m != null) {
    final region = m.group(1)!;
    // برای بک‌بلیز، فقط از ناحیه اصلی استفاده می‌کنیم (بدون alias)
    Uri at(String r) => Uri(
      scheme: endpoint.scheme,
      host: 's3.$r.backblazeb2.com',
      port: endpoint.hasPort ? endpoint.port : null,
    );
    return [at(region)];
  }
  // AWS S3
  final m2 = RegExp(r'^s3\.([a-z0-9-]+)\.amazonaws\.com$')
      .firstMatch(endpoint.host);
  if (m2 != null) {
    final region = m2.group(1)!;
    Uri at(String r) => Uri(
      scheme: endpoint.scheme,
      host: 's3.$r.amazonaws.com',
      port: endpoint.hasPort ? endpoint.port : null,
    );
    return [at(region)];
  }
  // قدیمی: آروان (برای سازگاری با تنظیمات قبلی)
  final m3 = RegExp(r'^s3\.([a-z0-9-]+)\.arvanstorage\.(ir|com)$')
      .firstMatch(endpoint.host);
  if (m3 == null) return const [];
  final region = m3.group(1)!;
  final tld = m3.group(2)!;
  final other = tld == 'ir' ? 'com' : 'ir';
  const arvanRegionAliases = {
    'ir-central1': 'ir-thr-at1',
    'ir-thr-at1': 'ir-central1',
  };
  final alias = arvanRegionAliases[region];
  Uri at(String r, String t) => Uri(
    scheme: endpoint.scheme,
    host: 's3.$r.arvanstorage.$t',
    port: endpoint.hasPort ? endpoint.port : null,
  );
  return [
    at(region, other),
    if (alias != null) at(alias, tld),
    if (alias != null) at(alias, other),
  ];
}

/// نام صندوقچه (Bucket) طبق قواعد S3.
final RegExp bucketNameRe = RegExp(r'^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$');

/// اگر مالک آدرس خود صندوقچه را بچسباند (`https://payesh-bucket.s3.us-east-005.backblazeb2.com`)،
/// آدرس سرور و نام صندوقچه را جدا می‌کند: `(s3.us-east-005.backblazeb2.com, payesh-bucket)`.
/// پشتیبانی از بک‌بلیز، AWS S3 و قدیمی آروان.
(String endpoint, String bucket)? splitBucketHost(String input) {
  var s = input.trim();
  if (s.isEmpty) return null;
  if (!s.contains('://')) s = 'https://$s';
  final Uri u;
  try {
    u = Uri.parse(s);
  } on FormatException {
    return null;
  }
  // بک‌بلیز: bucket.s3.region.backblazeb2.com
  final m = RegExp(
    r'^([a-z0-9][a-z0-9.-]*[a-z0-9])\.(s3\.[a-z0-9-]+\.backblazeb2\.com)$',
  ).firstMatch(u.host.toLowerCase());
  if (m != null && bucketNameRe.hasMatch(m.group(1)!)) {
    return ('${u.scheme}://${m.group(2)}', m.group(1)!);
  }
  // AWS S3: bucket.s3.region.amazonaws.com
  final m2 = RegExp(
    r'^([a-z0-9][a-z0-9.-]*[a-z0-9])\.(s3\.[a-z0-9-]+\.amazonaws\.com)$',
  ).firstMatch(u.host.toLowerCase());
  if (m2 != null && bucketNameRe.hasMatch(m2.group(1)!)) {
    return ('${u.scheme}://${m2.group(2)}', m2.group(1)!);
  }
  // قدیمی: آروان (برای سازگاری)
  final m3 = RegExp(
    r'^([a-z0-9][a-z0-9.-]*[a-z0-9])\.(s3\.[a-z0-9-]+\.arvanstorage\.(?:ir|com))$',
  ).firstMatch(u.host.toLowerCase());
  if (m3 != null && bucketNameRe.hasMatch(m3.group(1)!)) {
    return ('${u.scheme}://${m3.group(2)}', m3.group(1)!);
  }
  return null;
}

/// همان قاعدهٔ سرور مدرسه (server/s3mem.js ensureBucket) برای وقتی که نام صندوقچه خالی است.
String? pickBucket(List<String> names) {
  if (names.isEmpty) return null;
  for (final n in names) {
    if (RegExp('payesh', caseSensitive: false).hasMatch(n)) return n;
  }
  for (final n in names) {
    if (RegExp('(school|madrese|مدرسه)', caseSensitive: false).hasMatch(n)) {
      return n;
    }
  }
  return names.first;
}

final class S3Settings {
  const S3Settings({
    required this.endpoint,
    required this.accessKey,
    required this.secretKey,
    this.bucket = '',
  });

  final Uri endpoint;
  final String accessKey;
  final String secretKey;

  /// خالی = خودکار (همان قاعدهٔ سرور مدرسه، [pickBucket]).
  final String bucket;

  S3Settings withEndpoint(Uri e) => S3Settings(
    endpoint: e,
    accessKey: accessKey,
    secretKey: secretKey,
    bucket: bucket,
  );

  S3Settings withBucket(String b) => S3Settings(
    endpoint: endpoint,
    accessKey: accessKey,
    secretKey: secretKey,
    bucket: b,
  );

  /// همان مقصد (آدرس، صندوقچه و کلیدها)؟
  bool sameTarget(S3Settings o) =>
      endpointText(endpoint) == endpointText(o.endpoint) &&
      bucket == o.bucket &&
      accessKey == o.accessKey &&
      secretKey == o.secretKey;

  String encode() => jsonEncode({
    'v': 1,
    'endpoint': endpointText(endpoint),
    'access_key': accessKey,
    'secret_key': secretKey,
    if (bucket.isNotEmpty) 'bucket': bucket,
  });

  static S3Settings? decode(String? text) {
    if (text == null) return null;
    final Object? j = jsonDecode(text);
    if (j is! Map<String, Object?> || j['v'] != 1) return null;
    final e = normalizeS3Endpoint(j['endpoint'] as String?);
    final a = j['access_key'], k = j['secret_key'], b = j['bucket'] ?? '';
    if (e == null || a is! String || k is! String || b is! String) return null;
    if (b.isNotEmpty && !bucketNameRe.hasMatch(b)) return null;
    return S3Settings(endpoint: e, accessKey: a, secretKey: k, bucket: b);
  }

  static Future<S3Settings?> load(SecureStore store) async =>
      decode(await store.read(S3Keys.settings));

  Future<void> save(SecureStore store) =>
      store.write(S3Keys.settings, encode());

  static Future<void> clear(SecureStore store) => store.delete(S3Keys.settings);
}

/// خطای اعتبارسنجی فرم دیتابیس (متن فارسی) یا null.
String? validateS3Form({
  required String endpoint,
  required String accessKey,
  required String secretKey,
  String bucket = '',
}) {
  if (normalizeS3Endpoint(endpoint) == null) {
    return 'آدرس دیتابیس معتبر نیست. نمونه: s3.ir-central1.arvanstorage.ir';
  }
  if (accessKey.trim().length < 3 || accessKey.trim().contains(RegExp(r'\s'))) {
    return 'Access Key را درست وارد کنید.';
  }
  if (secretKey.trim().length < 3 || secretKey.trim().contains(RegExp(r'\s'))) {
    return 'Secret Key را درست وارد کنید.';
  }
  if (bucket.trim().isNotEmpty && !bucketNameRe.hasMatch(bucket.trim())) {
    return 'نام صندوقچه معتبر نیست (فقط حروف کوچک انگلیسی، عدد و خط تیره؛ مثل payesh-madrese).';
  }
  return null;
}

String _two(int n) => n.toString().padLeft(2, '0');

/// `YYYYMMDDTHHMMSSZ` (UTC).
String amzDate(DateTime t) {
  final u = t.toUtc();
  return '${u.year}${_two(u.month)}${_two(u.day)}T${_two(u.hour)}${_two(u.minute)}${_two(u.second)}Z';
}

List<int> _hmac(List<int> key, String data) =>
    Hmac(sha256, key).convert(utf8.encode(data)).bytes;

/// سرآیند Authorization در AWS Signature Version 4 (درخواست بدون بدنه و بدون پرس‌وجو).
/// [headers] با نام‌های حروف‌کوچک؛ همهٔ آن‌ها امضا می‌شوند.
/// کدگذاری RFC 3986 (همان قاعدهٔ AWS)؛ [keepSlash] برای مسیر.
String uriEncode(String s, {bool keepSlash = false}) {
  final out = StringBuffer();
  for (final c in utf8.encode(s)) {
    final ok =
        (c >= 0x41 && c <= 0x5a) ||
        (c >= 0x61 && c <= 0x7a) ||
        (c >= 0x30 && c <= 0x39) ||
        c == 0x2d ||
        c == 0x5f ||
        c == 0x2e ||
        c == 0x7e ||
        (keepSlash && c == 0x2f);
    out.write(
      ok
          ? String.fromCharCode(c)
          : '%${c.toRadixString(16).toUpperCase().padLeft(2, '0')}',
    );
  }
  return out.toString();
}

String _canonicalQuery(Map<String, String> q) {
  final keys = q.keys.toList()..sort();
  return keys.map((k) => '${uriEncode(k)}=${uriEncode(q[k]!)}').join('&');
}

String sigV4Authorization({
  required String method,
  required String path,
  Map<String, String> query = const {},
  required Map<String, String> headers,
  required String payloadHash,
  required String region,
  required String service,
  required String accessKey,
  required String secretKey,
  required String amzDateTime,
}) {
  final names = headers.keys.map((k) => k.toLowerCase()).toList()..sort();
  final lower = {
    for (final e in headers.entries) e.key.toLowerCase(): e.value.trim(),
  };
  final canonicalHeaders = names.map((n) => '$n:${lower[n]}\n').join();
  final signed = names.join(';');
  final canonical = [
    method,
    path,
    _canonicalQuery(query),
    canonicalHeaders,
    signed,
    payloadHash,
  ].join('\n');
  final day = amzDateTime.substring(0, 8);
  final scope = '$day/$region/$service/aws4_request';
  final toSign = [
    'AWS4-HMAC-SHA256',
    amzDateTime,
    scope,
    sha256.convert(utf8.encode(canonical)).toString(),
  ].join('\n');
  var k = _hmac(utf8.encode('AWS4$secretKey'), day);
  k = _hmac(k, region);
  k = _hmac(k, service);
  k = _hmac(k, 'aws4_request');
  final sig = Hmac(sha256, k).convert(utf8.encode(toSign)).toString();
  return 'AWS4-HMAC-SHA256 Credential=$accessKey/$scope, SignedHeaders=$signed, Signature=$sig';
}

final class S3Response {
  const S3Response(
    this.status,
    this.body, {
    this.rawBytes,
    this.wireBytes,
    this.etag,
    this.latencyMs,
  });
  final int status;
  final String body;

  /// ردیف ۱۹۸-U4: زمان پاسخ واقعی = برقراری اتصال + انتظار تا سرآیند پاسخ؛ بدون زمان
  /// فرستادن بدنهٔ بزرگ (بارگذاری پشتیبان) و بدون زمان دریافت بدنه. null در جعلی‌ها.
  final int? latencyMs;

  /// سرآیند ETag پاسخ (برای تکه‌های بارگذاری تکه‌ای)؛ null در جعلی‌هایی که نمی‌دهند.
  final String? etag;

  /// تعداد واقعی بایت‌های بدنه که از شبکه رسید (برای شمارش ترافیک)؛ null در جعلی‌ها.
  final int? wireBytes;

  /// بدنهٔ خام (برای فایل‌های دودویی). در آزمون‌ها اگر نباشد، همان [body] است.
  final Uint8List? rawBytes;

  List<int> get bytes => rawBytes ?? utf8.encode(body);
}

/// انتقال HTTP (در آزمون‌ها جعلی).
abstract interface class S3Transport {
  Future<S3Response> send(
    String method,
    Uri url,
    Map<String, String> headers, [
    List<int>? body,
  ]);
  void close();
}

/// ریشه‌های سیستم + زنجیر رسمی Let's Encrypt (trust_bundle.dart). گواهی‌ای که از قبل در انبار
/// باشد خطای «تکراری» می‌دهد و نادیده گرفته می‌شود؛ هیچ بررسی‌ای خاموش نمی‌شود.
///
/// ردیف ۱۵۹: حالت پیش‌فرض (ریشه‌های سیستم + همین زنجیر) یک بار ساخته و بین همهٔ اتصال‌ها
/// مشترک می‌شود؛ پیش‌تر هر درخواست انبار ریشه‌های ویندوز را از نو بار می‌کرد.
SecurityContext ownerTrustContext({
  bool withTrustedRoots = true,
  List<String> pems = letsEncryptChainPems,
}) {
  if (withTrustedRoots && identical(pems, letsEncryptChainPems)) {
    return _sharedTrust ??= _buildTrust(true, pems);
  }
  return _buildTrust(withTrustedRoots, pems);
}

SecurityContext? _sharedTrust;

SecurityContext _buildTrust(bool withTrustedRoots, List<String> pems) {
  final c = SecurityContext(withTrustedRoots: withTrustedRoots);
  // ردیف ۱۶۸: انبار ریشهٔ ویندوز ۷/۸
  if (withTrustedRoots) {
    addLegacyWindowsRoots(c);
  }
  for (final p in pems) {
    try {
      c.setTrustedCertificatesBytes(utf8.encode(p));
    } on TlsException {
      // از قبل در انبار هست
    }
  }
  return c;
}

/// انتقالی که پس از خطا می‌تواند اتصال‌هایش را دور بریزد و از نو بسازد.
abstract interface class ResettableTransport {
  void reset();
}

/// مخزن مشترک اتصال‌های HTTP به دیتابیس (ردیف ۱۵۹).
///
/// ریشهٔ کندی و خطای «بار لحظه‌ای» در حالت بیکار: هر کار پس‌زمینه (حضور سیستم کمکی، صف کارها،
/// سیاست زیرساخت، سنجش ۵ ثانیه‌ای داشبورد، …) یک HttpClient تازه می‌ساخت و بعد می‌بست، و
/// اتصال بیکار هم پس از ۵ ثانیه بسته می‌شد. نتیجه: حدود ۳۵ دست‌دهی TCP+TLS تازه در دقیقه
/// بدون هیچ کاربری. روی شبکه‌هایی که اتصال تازه گاهی ۱۰ تا ۲۰ ثانیه طول می‌کشد (مثلاً تونل
/// VPN/TUN)، همین دست‌دهی‌ها p95 را به ~۱۰ ثانیه و مهلت‌های تمام‌شده را به «نرخ خطا» تبدیل
/// می‌کردند — درحالی‌که درخواست روی اتصال باز همیشه ۴۰ تا ۱۲۰ میلی‌ثانیه بود.
///
/// اکنون همهٔ [IoS3Transport]های پیش‌فرض یک HttpClient مشترک دارند؛ اتصال‌های keep-alive تا
/// [idle] باز می‌مانند (آروان: `Keep-Alive: timeout=65`) و [IoS3Transport.close] فقط «رها
/// کردن» است. [recycle] پس از خطای شبکه اتصال‌های بیکار را دور می‌ریزد بی‌آنکه درخواست‌های
/// در جریانِ دیگران را قطع کند.
final class S3ConnectionPool {
  S3ConnectionPool._(this.connectTimeout, this.context);

  /// زیر مهلت keep-alive سرور (آروان ۶۵ ثانیه) تا سراغ سوکتی که سرور بسته نرویم.
  static const Duration idle = Duration(seconds: 45);

  final Duration connectTimeout;
  final SecurityContext context;
  HttpClient? _client;
  HttpOverrides? _overrides;

  /// تعداد HttpClientهایی که این مخزن ساخته (برای آزمون‌ها و عیب‌یابی).
  int clientsCreated = 0;

  static final Map<Duration, S3ConnectionPool> _shared = {};

  static S3ConnectionPool shared(Duration connectTimeout) =>
      _shared.putIfAbsent(
        connectTimeout,
        () => S3ConnectionPool._(connectTimeout, ownerTrustContext()),
      );

  HttpClient get client {
    final c = _client;
    // آزمون‌ها HttpOverrides را عوض می‌کنند؛ HttpClientِ ساخته‌شده زیر override قبلی کنار می‌رود
    if (c != null && identical(_overrides, HttpOverrides.current)) return c;
    c?.close();
    _overrides = HttpOverrides.current;
    clientsCreated++;
    final c2 = HttpClient(context: context)
      ..connectionTimeout = connectTimeout
      ..idleTimeout = idle;
    // ردیف ۱۹۱: دیتابیس داخلی (.ir) با VPN روشن ⇒ مستقیم از کارت شبکهٔ واقعی (نه از تونل)
    final route = DirectRoute.instance;
    if (route.enabled && HttpOverrides.current == null) {
      c2.connectionFactory = (uri, host, port) =>
          route.connectionFactory(uri, host, port, context);
      // IP واقعی رسید / مهلت تمام شد ⇒ اتصال‌های keep-alive ِ VPN کنار بروند
      route.onRouteChange(recycle);
    }
    return _client = c2;
  }

  /// اتصال‌های بیکار دور ریخته می‌شوند (و DNS از نو)؛ درخواست‌های در جریان تمام می‌شوند.
  void recycle() {
    final c = _client;
    _client = null;
    c?.close();
  }

  /// فقط برای آزمون‌ها و خروج برنامه.
  static void closeAll() {
    for (final p in _shared.values) {
      p._client?.close(force: true);
      p._client = null;
    }
    _shared.clear();
  }
}

final class IoS3Transport implements S3Transport, ResettableTransport {
  IoS3Transport({
    Duration timeout = const Duration(seconds: 20),
    SecurityContext? context,
    this.maxBytes = 0,
  }) : _timeout = timeout,
       _connectTimeout = timeout < const Duration(seconds: 10)
           ? timeout
           : const Duration(seconds: 10),
       _context = context ?? ownerTrustContext() {
    // اعتماد پیش‌فرض ⇒ مخزن مشترک؛ اعتماد سفارشی (آزمون‌ها) ⇒ HttpClient خصوصی
    _pool = context == null ? S3ConnectionPool.shared(_connectTimeout) : null;
    _own = _pool == null ? _newClient() : null;
  }
  final Duration _timeout;
  final Duration _connectTimeout;
  final SecurityContext _context;
  late final S3ConnectionPool? _pool;
  HttpClient? _own;

  HttpClient get _client => _pool?.client ?? _own!;

  /// اگر > 0: بدنهٔ خام تا این اندازه نگه داشته می‌شود ([S3Response.rawBytes]).
  final int maxBytes;

  /// آخرین نشانی IP که هر میزبان از آن جواب داد (برای وقتی که DNS موقتاً جواب نمی‌دهد).
  static final Map<String, InternetAddress> _known = {};

  /// فقط برای آزمون‌ها.
  static void rememberAddress(String host, InternetAddress a) =>
      _known[host] = a;
  static void forgetAddresses() => _known.clear();

  HttpClient _newClient() => HttpClient(context: _context)
    ..connectionTimeout = _connectTimeout
    ..idleTimeout = S3ConnectionPool.idle;

  /// اتصال‌های قبلی (و نتیجهٔ DNS آن‌ها) دور ریخته می‌شوند؛ درخواست بعدی از نو وصل می‌شود.
  @override
  void reset() {
    final p = _pool;
    if (p != null) {
      p.recycle();
      return;
    }
    _own?.close(force: true);
    _own = _newClient();
  }

  /// اتصال مستقیم به IP شناخته‌شده، با همان نام میزبان برای SNI و بررسی گواهی.
  HttpClient _pinnedClient(String host, InternetAddress ip) =>
      HttpClient(context: _context)
        ..connectionTimeout = _connectTimeout
        ..findProxy = ((_) => 'DIRECT')
        ..connectionFactory = (uri, proxyHost, proxyPort) async {
          final port = uri.hasPort
              ? uri.port
              : (uri.scheme == 'https' ? 443 : 80);
          final task = await Socket.startConnect(ip, port);
          if (uri.scheme != 'https') return task;
          return ConnectionTask.fromSocket(
            task.socket.then(
              (raw) => SecureSocket.secure(raw, host: host, context: _context),
            ),
            task.cancel,
          );
        };

  static bool _lookupFailed(SocketException e) {
    final m = '${e.message} ${e.osError?.message ?? ''}'.toLowerCase();
    return m.contains('lookup') ||
        m.contains('no address') ||
        m.contains('name or service') ||
        m.contains('nodename') ||
        m.contains('getaddrinfo');
  }

  @override
  Future<S3Response> send(
    String method,
    Uri url,
    Map<String, String> headers, [
    List<int>? body,
  ]) async {
    try {
      return await _send(_client, method, url, headers, body);
    } on SocketException catch (e) {
      final ip = _known[url.host];
      if (ip == null || !_lookupFailed(e)) rethrow;
      final c = _pinnedClient(url.host, ip);
      try {
        return await _send(c, method, url, headers, body);
      } finally {
        c.close(force: true);
      }
    } on HttpException {
      /* ردیف ۱۶۹: روی برخی ماشین‌ها (DNS محلی/پروکسی) شکستِ جست‌وجوی نام
         با HttpException ظاهر می‌شود، نه SocketException — قراردادِ
         isReachabilityError هر دو را «نرسیدن به آدرس» می‌داند؛ اگر IP
         سالمِ همان میزبان را بلدیم، با همان امتحان کن. */
      final ip = _known[url.host];
      if (ip == null) rethrow;
      final c = _pinnedClient(url.host, ip);
      try {
        return await _send(c, method, url, headers, body);
      } finally {
        c.close(force: true);
      }
    }
  }

  Future<S3Response> _send(
    HttpClient client,
    String method,
    Uri url,
    Map<String, String> headers,
    List<int>? body,
  ) async {
    final sw = Stopwatch()..start();
    final req = await client.openUrl(method, url).timeout(_timeout);
    final connectMs = sw.elapsedMilliseconds;
    req.followRedirects = false;
    headers.forEach((k, v) {
      if (k != 'host') req.headers.set(k, v);
    });
    if (body != null) {
      req.contentLength = body.length;
      req.add(body);
      // ردیف ۱۹۸-U4: زمان فرستادن بدنه (پهنای باند بالارو) زمان پاسخ سرور نیست
      if (body.length >= 16 * 1024) await req.flush().timeout(_timeout);
    }
    final sentAt = sw.elapsedMilliseconds;
    final res = await req.close().timeout(_timeout);
    final latency = connectMs + (sw.elapsedMilliseconds - sentAt);
    final addr = res.connectionInfo?.remoteAddress;
    if (addr != null && InternetAddress.tryParse(url.host) == null) {
      // Row 169: rebuilt from the address so the 32-bit edition (own InternetAddress type,
      // no connection info) compiles; natively the same IP is remembered.
      _known[url.host] = InternetAddress(addr.address, type: addr.type);
    }
    if (maxBytes > 0) {
      final b = BytesBuilder(copy: false);
      await for (final chunk in res.timeout(_timeout)) {
        b.add(chunk);
        if (b.length > maxBytes) {
          throw const S3Failure('فایل از سقف مجاز بزرگ‌تر است.');
        }
      }
      final raw = b.takeBytes();
      final head = raw.length > 65536 ? raw.sublist(0, 65536) : raw;
      return S3Response(
        res.statusCode,
        utf8.decode(head, allowMalformed: true),
        rawBytes: raw,
        wireBytes: raw.length,
        etag: res.headers.value('etag'),
        latencyMs: latency,
      );
    }
    // متن تا ۶۴K نویسه نگه داشته می‌شود، اما همهٔ بایت‌ها شمرده می‌شوند
    final b = BytesBuilder(copy: false);
    var wire = 0;
    await for (final chunk in res.timeout(_timeout)) {
      wire += chunk.length;
      if (b.length < 4 * 65536) b.add(chunk);
    }
    final text = utf8.decode(b.takeBytes(), allowMalformed: true);
    return S3Response(
      res.statusCode,
      text.length > 65536 ? text.substring(0, 65536) : text,
      wireBytes: wire,
      etag: res.headers.value('etag'),
      latencyMs: latency,
    );
  }

  /// مخزن مشترک: فقط رها کردن (اتصال keep-alive برای کار بعدی می‌ماند)؛ خصوصی: بستن.
  @override
  void close() => _own?.close(force: true);
}

final class S3TestResult {
  const S3TestResult.ok(this.buckets) : ok = true, error = null;
  const S3TestResult.fail(this.error) : ok = false, buckets = const [];
  final bool ok;
  final String? error;
  final List<String> buckets;
}

/// خطای ارتباط با دیتابیس، با متن فارسی برای نمایش.
final class S3Failure implements Exception {
  const S3Failure(this.messageFa, {this.status = 0, this.code});
  final String messageFa;
  final int status;
  final String? code;
  @override
  String toString() => messageFa;
}

String? _xmlTag(String xml, String tag) =>
    RegExp('<$tag>([^<]*)</$tag>').firstMatch(xml)?.group(1);

String _failText(int status, String? code) => switch (code) {
  'InvalidAccessKeyId' => 'Access Key نادرست است یا در این ناحیه وجود ندارد.',
  'SignatureDoesNotMatch' => 'Secret Key نادرست است.',
  'RequestTimeTooSkewed' =>
    'ساعت این دستگاه با سرور فاصله دارد. تاریخ و ساعت ویندوز را درست کنید.',
  'AccessDenied' => 'این کلید اجازهٔ دسترسی ندارد (AccessDenied).',
  'NoSuchBucket' => 'این صندوقچه (Bucket) در این حساب پیدا نشد.',
  _ =>
    'پاسخ نامنتظره از سرور دیتابیس: کد $status${code == null ? '' : ' ($code)'}',
};

/// تلاش‌های دوباره برای همهٔ درخواست‌های دیتابیس (آزمون‌ها می‌توانند عوضش کنند).
RetryPolicy s3RetryPolicy = const RetryPolicy();

/// خطای «به آدرس نرسیدیم» (نه پاسخ سرور) — آدرس جایگزین ارزش امتحان دارد.
final class _Unreachable implements Exception {
  const _Unreachable(this.cause);
  final Object cause;
}

S3Failure _networkFailure(Object e) => switch (e) {
  TimeoutException() => const S3Failure(
    'پاسخی از سرور دیتابیس نیامد (مهلت تمام شد). اتصال اینترنت را بررسی کنید.',
  ),
  HandshakeException(:final osError, :final message) => S3Failure(
    'گواهی امنیتی (TLS) سرور دیتابیس پذیرفته نشد'
    '${(osError?.message ?? message).trim().isEmpty ? '.' : ': ${(osError?.message ?? message).trim()}'}',
  ),
  HttpException() => const S3Failure(
    'ارتباط با سرور دیتابیس نیمه‌کاره قطع شد.',
  ),
  _ => const S3Failure(
    'ارتباط با سرور دیتابیس برقرار نشد. اتصال اینترنت یا آدرس را بررسی کنید.',
  ),
};

/// یک درخواست امضاشده (SigV4، مسیر-محور روی همان آدرس). ناحیه از آدرس؛ اگر سرور ناحیهٔ دیگری
/// پیشنهاد کند، یک بار دیگر با همان. پاسخ 2xx یا 404 برمی‌گردد؛ بقیه ⇒ [S3Failure].
///
/// پایداری: خطای گذرای شبکه و پاسخ‌های ۴۰۸/۴۲۹/۵xx با فاصلهٔ نمایی + لرزش دوباره فرستاده
/// می‌شوند (با اتصال تازه)؛ اگر خود آدرس در دسترس نبود، آدرس‌های جایگزینِ همان فضای
/// ذخیره‌سازی امتحان می‌شوند و آدرسی که جواب داد برای درخواست‌های بعدی اول می‌آید.
Future<S3Response> s3Request(
  S3Settings s,
  S3Transport transport, {
  String method = 'GET',
  String path = '/',
  Map<String, String> query = const {},
  List<int>? body,
  String? contentType,
  DateTime Function()? now,
  Map<String, String> amzHeaders = const {},
}) async {
  final configured = endpointText(s.endpoint);
  final routes = EndpointRoutes.order(
    s.endpoint,
    s3EndpointAlternates(s.endpoint),
    endpointText,
  );
  Object? firstCause;
  for (var i = 0; i < routes.length; i++) {
    final ep = routes[i];
    try {
      final r = await _s3RequestAt(
        ep == s.endpoint ? s : s.withEndpoint(ep),
        transport,
        method: method,
        path: path,
        query: query,
        body: body,
        contentType: contentType,
        now: now,
        amzHeaders: amzHeaders,
        // آدرس اول همهٔ تلاش‌ها را دارد؛ جایگزین‌ها فقط یک تلاش (تا قطعی واقعی طول نکشد)
        policy: i == 0 ? s3RetryPolicy : RetryPolicy.none,
      );
      EndpointRoutes.good(configured, endpointText(ep));
      return r;
    } on _Unreachable catch (u) {
      firstCause ??= u.cause;
      if (transport is ResettableTransport) {
        (transport as ResettableTransport).reset();
      }
    } on S3Failure {
      // پاسخ خطای یک آدرس جایگزین جای خطای اصلی (نرسیدن به آدرس تنظیم‌شده) را نمی‌گیرد
      if (firstCause == null) rethrow;
    }
  }
  throw _networkFailure(firstCause ?? const SocketException(''));
}

Future<S3Response> _s3RequestAt(
  S3Settings s,
  S3Transport transport, {
  required String method,
  required String path,
  required Map<String, String> query,
  required List<int>? body,
  required String? contentType,
  required DateTime Function()? now,
  required RetryPolicy policy,
  Map<String, String> amzHeaders = const {},
}) async {
  var region = regionFor(s.endpoint);
  final payloadHash = body == null
      ? _emptySha256
      : sha256.convert(body).toString();
  final canonicalPath = uriEncode(path, keepSlash: true);
  var regionRetried = false;
  for (var attempt = 0; ; attempt++) {
    final date = amzDate((now ?? DateTime.now)());
    final hostHeader = s.endpoint.hasPort
        ? '${s.endpoint.host}:${s.endpoint.port}'
        : s.endpoint.host;
    final headers = {
      'host': hostHeader,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': date,
      'content-type': ?contentType,
      // ردیف ۱۶۴: سرآیندهای x-amz-* (مثل x-amz-acl) هم امضا می‌شوند
      for (final e in amzHeaders.entries)
        if (e.key.toLowerCase().startsWith('x-amz-') ||
            e.key.toLowerCase() == 'cache-control')
          e.key.toLowerCase(): e.value,
    };
    headers['authorization'] = sigV4Authorization(
      method: method,
      path: canonicalPath,
      query: query,
      headers: Map.of(headers),
      payloadHash: payloadHash,
      region: region,
      service: 's3',
      accessKey: s.accessKey.trim(),
      secretKey: s.secretKey.trim(),
      amzDateTime: date,
    );
    final url = Uri.parse(
      '${endpointText(s.endpoint)}$canonicalPath'
      '${query.isEmpty ? '' : '?${_canonicalQuery(query)}'}',
    );
    final S3Response r;
    final sw = Stopwatch()..start();
    final sent = requestHeadBytes(method, url, headers) + (body?.length ?? 0);
    try {
      r = await transport.send(method, url, headers, body);
      NetMeter.record(
        NetMeter.db,
        sent: sent,
        received: (r.wireBytes ?? r.bytes.length) + 200,
        elapsedMs: sw.elapsedMilliseconds,
        latencyMs: r.latencyMs,
        what: '$method ${NetMeter.pathClass(path)}',
        ok: r.status < 500,
      );
    } on S3Failure {
      NetMeter.record(NetMeter.db, sent: sent, elapsedMs: 0, ok: false);
      rethrow;
    } on Object catch (e) {
      NetMeter.record(NetMeter.db, sent: sent, elapsedMs: 0, ok: false);
      if (!isReachabilityError(e)) rethrow;
      if (attempt + 1 < policy.attempts && isTransientNetworkError(e)) {
        // اتصال تازه (سوکت و DNS از نو) و کمی صبر
        if (transport is ResettableTransport) {
          (transport as ResettableTransport).reset();
        }
        await Future<void>.delayed(policy.delayFor(attempt));
        continue;
      }
      throw _Unreachable(e);
    }
    if ((r.status >= 200 && r.status < 300) ||
        (r.status == 404 && _xmlTag(r.body, 'Code') != 'NoSuchBucket')) {
      return r;
    }
    final code = _xmlTag(r.body, 'Code');
    final hinted = _xmlTag(r.body, 'Region');
    if (!regionRetried &&
        hinted != null &&
        hinted.isNotEmpty &&
        hinted != region &&
        (code == 'AuthorizationHeaderMalformed' ||
            r.status == 301 ||
            r.status == 400)) {
      region = hinted;
      regionRetried = true;
      continue;
    }
    if (isTransientStatus(r.status) && attempt + 1 < policy.attempts) {
      await Future<void>.delayed(policy.delayFor(attempt));
      continue;
    }
    throw S3Failure(_failText(r.status, code), status: r.status, code: code);
  }
}

/// فهرست صندوقچه‌ها (ListBuckets): آزمون واقعی کلیدها روی همان آدرس.
Future<S3TestResult> testS3Connection(
  S3Settings s,
  S3Transport transport, {
  DateTime Function()? now,
}) async {
  try {
    final r = await s3Request(s, transport, now: now);
    if (r.status != 200) {
      return S3TestResult.fail(_failText(r.status, _xmlTag(r.body, 'Code')));
    }
    final names = RegExp(r'<Bucket>\s*<Name>([^<]+)</Name>')
        .allMatches(r.body)
        .map((m) => m.group(1)!)
        .toList();
    return S3TestResult.ok(names);
  } on S3Failure catch (e) {
    return S3TestResult.fail(e.messageFa);
  }
}

/// نوشتن یک شیء کوچک (JSON) در صندوقچهٔ [s].
Future<void> s3PutJson(
  S3Settings s,
  S3Transport t,
  String key,
  String json, {
  DateTime Function()? now,
  Map<String, String> headers = const {},
}) async {
  final r = await s3Request(
    s,
    t,
    method: 'PUT',
    path: '/${s.bucket}/$key',
    body: utf8.encode(json),
    contentType: 'application/json; charset=utf-8',
    now: now,
    amzHeaders: headers,
  );
  if (r.status == 404) throw S3Failure(_failText(404, 'NoSuchBucket'));
}

/// خواندن یک شیء؛ null اگر نباشد.
Future<String?> s3GetText(
  S3Settings s,
  S3Transport t,
  String key, {
  DateTime Function()? now,
}) async {
  final r = await s3Request(s, t, path: '/${s.bucket}/$key', now: now);
  return r.status == 404 ? null : r.body;
}

/// کلیدهای زیر یک پیشوند (ListObjectsV2، حداکثر [max]).
Future<List<String>> s3ListKeys(
  S3Settings s,
  S3Transport t,
  String prefix, {
  int max = 100,
  DateTime Function()? now,
}) async {
  final r = await s3Request(
    s,
    t,
    path: '/${s.bucket}',
    query: {'list-type': '2', 'max-keys': '$max', 'prefix': prefix},
    now: now,
  );
  if (r.status == 404) return const [];
  final raw = r.rawBytes;
  return RegExp(r'<Key>([^<]+)</Key>')
      .allMatches(raw != null ? utf8.decode(raw, allowMalformed: true) : r.body)
      .map((m) => m.group(1)!.replaceAll('&amp;', '&'))
      .toList();
}

/// یک فایل در فهرست صندوقچه.
final class S3Object {
  const S3Object(this.key, this.size, this.modified, [this.etag = '']);
  final String key;
  final int size;
  final DateTime? modified;

  /// اثر محتوا از فهرست S3 (بدون نقل‌قول)؛ خالی اگر سرور نداد.
  final String etag;
}

String _unxml(String s) => s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

/// فهرست کامل زیر یک پیشوند (ListObjectsV2 با صفحه‌بندی؛ حداکثر [maxPages] × ۱۰۰۰ فایل).
///
/// ردیف ۱۵۵: پاسخ از بایت‌های خام خوانده می‌شود؛ اگر انتقال متن را بریده باشد (بدون
/// `</ListBucketResult>` — انتقال پیش‌فرض متن را در ۶۴K نویسه نگه می‌دارد و هر فایل در فهرست
/// آروان حدود ۳۰۰ بایت است)، همان صفحه با صفحه‌های کوچک‌تر دوباره خوانده می‌شود تا هیچ
/// فایلی جا نماند.
Future<(List<S3Object>, bool)> s3ListObjects(
  S3Settings s,
  S3Transport t,
  String prefix, {
  int maxPages = 50,
  DateTime Function()? now,
}) async {
  final out = <S3Object>[];
  final maxItems = maxPages * 1000;
  String? token;
  var size = 1000;
  while (true) {
    final r = await s3Request(
      s,
      t,
      path: '/${s.bucket}',
      query: {
        'list-type': '2',
        'max-keys': '$size',
        'prefix': prefix,
        'continuation-token': ?token,
      },
      now: now,
    );
    if (r.status == 404) return (out, false);
    final raw = r.rawBytes;
    final xml = raw != null ? utf8.decode(raw, allowMalformed: true) : r.body;
    if (!xml.contains('</ListBucketResult>')) {
      if (size > 50) {
        size = size > 100 ? 100 : 50;
        continue;
      }
      throw const S3Failure('فهرست صندوقچه کامل خوانده نشد.');
    }
    for (final m in RegExp(
      r'<Contents>([\s\S]*?)</Contents>',
    ).allMatches(xml)) {
      final c = m.group(1)!;
      final key = _xmlTag(c, 'Key');
      if (key == null) continue;
      final mod = _xmlTag(c, 'LastModified');
      out.add(
        S3Object(
          _unxml(key),
          int.tryParse(_xmlTag(c, 'Size') ?? '') ?? 0,
          mod == null ? null : DateTime.tryParse(mod),
          _unxml(_xmlTag(c, 'ETag') ?? '').replaceAll('"', ''),
        ),
      );
    }
    final truncated = _xmlTag(xml, 'IsTruncated') == 'true';
    final next = truncated ? _xmlTag(xml, 'NextContinuationToken') : null;
    if (next == null) return (out, false);
    token = _unxml(next);
    if (out.length >= maxItems) return (out, true);
  }
}

/// خواندن خام یک فایل؛ null اگر نباشد.
Future<List<int>?> s3GetBytes(
  S3Settings s,
  S3Transport t,
  String key, {
  DateTime Function()? now,
}) async {
  final r = await s3Request(s, t, path: '/${s.bucket}/$key', now: now);
  return r.status == 404 ? null : r.bytes;
}

/// نوشتن خام (مثلاً فایل فشردهٔ به‌روزرسانی).
Future<void> s3PutBytes(
  S3Settings s,
  S3Transport t,
  String key,
  List<int> body, {
  String contentType = 'application/octet-stream',
  DateTime Function()? now,
}) async {
  final r = await s3Request(
    s,
    t,
    method: 'PUT',
    path: '/${s.bucket}/$key',
    body: body,
    contentType: contentType,
    now: now,
  );
  if (r.status == 404) throw S3Failure(_failText(404, 'NoSuchBucket'));
}

/// اندازهٔ هر تکه در بارگذاری تکه‌ای (S3 دست‌کم ۵ مگابایت می‌خواهد، جز تکهٔ آخر).
const int s3PartBytes = 8 << 20;

/// نوشتن یک فایل بزرگ به‌صورت تکه‌ای (S3 Multipart Upload) تا روی اینترنت کند هر درخواست کوتاه
/// بماند و قطع شدن یک تکه فقط همان تکه را دوباره بفرستد. [retry] هر گام را دربر می‌گیرد (مثلاً
/// تلاش دوباره با فاصله). اگر کار تمام نشود، بارگذاری نیمه‌کاره لغو می‌شود و فایل قبلی همان کلید
/// دست نمی‌خورد (کلید فقط با «پایان» جایگزین می‌شود).
Future<void> s3PutMultipart(
  S3Settings s,
  S3Transport Function() transport,
  String key,
  List<int> body, {
  String contentType = 'application/octet-stream',
  int partBytes = s3PartBytes,
  Future<void> Function(Future<void> Function() step)? retry,
}) async {
  final run = retry ?? (f) => f();
  final path = '/${s.bucket}/$key';
  Future<S3Response> req(
    String method,
    Map<String, String> query, {
    List<int>? b,
    String? ct,
  }) async {
    final t = transport();
    try {
      return await s3Request(
        s,
        t,
        method: method,
        path: path,
        query: query,
        body: b,
        contentType: ct,
      );
    } finally {
      t.close();
    }
  }

  String? id;
  await run(() async {
    final r = await req(
      'POST',
      const {'uploads': ''},
      b: const [],
      ct: contentType,
    );
    id = _xmlTag(r.body, 'UploadId');
  });
  final uploadId = id;
  if (uploadId == null || uploadId.isEmpty) {
    throw const S3Failure('دیتابیس بارگذاری تکه‌ای را نپذیرفت.');
  }
  try {
    final tags = <String>[];
    for (var off = 0, n = 1; off < body.length; off += partBytes, n++) {
      final end = off + partBytes < body.length ? off + partBytes : body.length;
      final part = body is Uint8List
          ? Uint8List.sublistView(body, off, end)
          : body.sublist(off, end);
      String? tag;
      await run(() async {
        final r = await req('PUT', {
          'partNumber': '$n',
          'uploadId': uploadId,
        }, b: part);
        tag = r.etag ?? '"${md5.convert(part)}"';
      });
      tags.add(tag!);
    }
    final x = StringBuffer('<CompleteMultipartUpload>');
    for (var i = 0; i < tags.length; i++) {
      final t = tags[i]
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
      x.write('<Part><PartNumber>${i + 1}</PartNumber><ETag>$t</ETag></Part>');
    }
    x.write('</CompleteMultipartUpload>');
    await run(() async {
      final r = await req(
        'POST',
        {'uploadId': uploadId},
        b: utf8.encode(x.toString()),
        ct: 'application/xml',
      );
      // S3 ممکن است خطای «پایان» را با کد ۲۰۰ و بدنهٔ <Error> بدهد
      if (r.body.contains('<Error>')) {
        final code = _xmlTag(r.body, 'Code');
        throw S3Failure(_failText(500, code), status: 500, code: code);
      }
    });
  } on Object {
    try {
      await req('DELETE', {'uploadId': uploadId});
    } on Object {
      // لغو هم نشد؛ S3 تکه‌های رهاشده را با قاعدهٔ چرخهٔ عمر پاک می‌کند
    }
    rethrow;
  }
}

/// پاک کردن یک فایل (نبودن هم یعنی پاک).
Future<void> s3Delete(
  S3Settings s,
  S3Transport t,
  String key, {
  DateTime Function()? now,
}) async {
  await s3Request(s, t, method: 'DELETE', path: '/${s.bucket}/$key', now: now);
}
