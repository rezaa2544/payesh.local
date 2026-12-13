// به‌روزرسانی پنل مالک در برنامه: بررسی، دریافت فقط تغییرات (آینهٔ آروان ⇐ GitHub)، اعمال و
// باز شدن دوباره (ویندوز)، یا APK درون برنامه (اندروید). کنترل مشترک: payesh_update.

import 'dart:async';

import 'package:payesh_core/io.dart';

import 'package:payesh_secure/payesh_secure.dart';
import 'package:payesh_update/payesh_update.dart';

import '../local/s3_client.dart';
import 'owner_update.dart';

// رابط برنامه (چراغ، کارت، AppUpdater) همهٔ payesh_update را از اینجا می‌گیرد.
export 'package:payesh_update/payesh_update.dart';

export 'owner_update.dart';

/// آینهٔ صندوقچهٔ آروان برای فایل‌های فشردهٔ به‌روزرسانی.
final class S3UpdateMirror implements UpdateMirror {
  S3UpdateMirror(this.s3, this.transport);
  final S3Settings s3;
  final S3Transport Function() transport;

  @override
  Future<List<int>?> get(String blob) async {
    final t = transport();
    try {
      return await s3GetBytes(s3, t, '$mirrorPrefix$blob');
    } finally {
      t.close();
    }
  }

  @override
  Future<void> put(String blob, List<int> gz) async {
    final t = transport();
    try {
      await s3PutBytes(s3, t, '$mirrorPrefix$blob', gz);
    } finally {
      t.close();
    }
  }
}

/// آینه ترکیبی: اول S3، سپس رله‌های سرور مدرسه، در نهایت GitHub (پیش‌فرض AppUpdater).
final class RelayUpdateMirror implements UpdateMirror {
  RelayUpdateMirror(this.relays, this.fallback);
  final List<Uri> relays;
  final UpdateMirror? fallback;

  @override
  Future<List<int>?> get(String blob) async {
    final client = HttpClient();
    try {
      for (final base in relays) {
        final uri = base.replace(path: '${base.path}$blob');
        try {
          final req = await client.getUrl(uri);
          req.followRedirects = true;
          req.maxRedirects = 5;
          req.headers.set(HttpHeaders.userAgentHeader, 'payesh-updater/2');
          req.headers.set(HttpHeaders.cacheControlHeader, 'no-cache');
          final res = await req.close();
          if (res.statusCode == 200) {
            final b = BytesBuilder(copy: false);
            await for (final c in res) {
              b.add(c);
            }
            return b.takeBytes();
          }
        } on Object {
          // ادامه به رله بعدی
        }
      }
      final List<int>? result = await fallback?.get(blob);
      return result;
    } finally {
      client.close();
    }
  }

  @override
  Future<void> put(String blob, List<int> gz) async {
    await fallback?.put(blob, gz);
  }
}

  /// شدهٔ به‌روزرسانی پنل مالک که از آینهٔ آروان (S3) و آینهٔ سرور مدرسه (relays) پشتیبانی می‌کند.
  final class OwnerUpdater extends AppUpdater {
    OwnerUpdater({
      required this.secure,
      super.http,
      S3Transport Function()? mirrorTransport,
      super.installDir,
      super.stagingRoot,
      super.manifestUrl,
      super.blobBase,
      super.windows,
      super.launcher,
      super.apkInstaller,
      super.openUrl,
      super.retry,
      super.exitApp,
      super.currentBuild,
      /// نشانی‌های سرور مدرسه برای آینهٔ به‌روزرسانی (رله).
      /// اگر داده شود، payesh_update ابتدا از این آدرس‌ها تلاش می‌کند؛ در صورت شکست به GitHub برمی‌گردد.
      /// باید یک تابع باشد که Future<List<Uri>> برگرداند (همان قرارداد AppUpdater.relays).
      super.relays,
    }) : mirrorTransport =
              mirrorTransport ??
              (() => IoS3Transport(
                maxBytes: 256 * 1024 * 1024,
                timeout: const Duration(minutes: 2),
              )),
          super(channel: ownerChannel, mirror: null);

  final SecureStore secure;
  final S3Transport Function() mirrorTransport;

  @override
  Future<UpdateMirror?> Function()? get mirror => _combinedMirror;

  Future<UpdateMirror?> _combinedMirror() async {
    // اولویت: ۱) آینه S3 آروان  ۲) رله‌های سرور مدرسه  ۳) GitHub (پیش‌فرض AppUpdater)
    final s3 = await _s3Mirror();
    final relayFn = relays;
    if (relayFn != null) {
      final relaysList = await relayFn();
      if (relaysList.isNotEmpty) {
        return RelayUpdateMirror(relaysList, s3);
      }
    }
    return s3;
  }

  Future<UpdateMirror?> _s3Mirror() async {
    try {
      final s = await S3Settings.load(secure);
      if (s == null || s.bucket.isEmpty) return null;
      return S3UpdateMirror(s, mirrorTransport);
    } on Object {
      return null;
    }
  }
}

/// پوشهٔ موقت پیش‌فرض (برای سازگاری با کد قبلی).
Directory defaultOwnerStaging() => AppUpdater.defaultStaging('PayeshOwner');
