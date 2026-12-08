/// گیت «بازبینی پنل مالک و بازیابی» — §۳ دستور مالک ۲۰۲۶-۱۲-۰۸.
///
/// معناشناسی «خطا ≠ نبود» در بازیابی/چرخش Secret وضعیت پلتفرم، فقط با fixture ساختگی
/// (صندوقچهٔ S3 درون‌حافظه و انبار امن درون‌حافظه؛ هیچ دادهٔ واقعی و هیچ شبکه‌ای):
///   • «نبود» فقط از ۴۰۴ِ خودِ شیء مجاز است (s3GetText ⇒ null)؛
///   • خطای کلید / JSON / schema / 403 / 429 / 5xx / مهلت، هرگز «synced» جعل نمی‌کند و
///     هرگز دادهٔ دوردست را بازنویسی نمی‌کند؛
///   • recoverRemoteState با کلید پیشین نادرست / دادهٔ ناسالم / نوشتن ناموفق: پاسخ false
///     صریح، بدون هیچ PUT و بدون دست‌خوردن پاکت دوردست.
/// هارنس (MemBucket/MemS3/Device) همان جعلی‌های test/local_platform_test.dart است.
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_owner/src/local/cloud_control.dart';
import 'package:payesh_owner/src/local/local_platform.dart';
import 'package:payesh_owner/src/local/s3_client.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_secure/payesh_secure.dart';

/// صندوقچهٔ درون‌حافظه: PUT/GET روی مسیر `/<bucket>/<key>` (امضا بررسی نمی‌شود).
final class MemBucket {
  final objects = <String, String>{};
  int puts = 0;

  /// این Access Key را مثل آروان با SignatureDoesNotMatch رد کن (403).
  String? deny;

  /// وضعیت اجباری برای GET شیء (مثل 429/500) به‌جای پاسخ عادی.
  int? getStatus;

  /// صندوقچه اصلاً نیست: 404 با کد NoSuchBucket (متمایز از 404 خود شیء).
  bool bucketMissing = false;

  /// توقف GET شیء برای آزمون مهلت.
  Completer<void>? getGate;
}

final class MemS3 implements S3Transport {
  MemS3(this.b);
  final MemBucket b;

  @override
  Future<S3Response> send(
    String method,
    Uri url,
    Map<String, String> headers, [
    List<int>? body,
  ]) async {
    final d = b.deny;
    if (d != null && '${headers['authorization']}'.contains('Credential=$d/')) {
      return const S3Response(
        403,
        '<Error><Code>SignatureDoesNotMatch</Code></Error>',
      );
    }
    final segs = url.pathSegments;
    final key = segs.skip(1).join('/');
    if (method == 'GET') {
      if (b.getGate != null) await b.getGate!.future;
      final s = b.getStatus;
      if (s != null) {
        return S3Response(s, '<Error><Code>SlowDown</Code></Error>');
      }
    }
    if (b.bucketMissing) {
      return const S3Response(404, '<Error><Code>NoSuchBucket</Code></Error>');
    }
    if (method == 'PUT') {
      b.objects[key] = utf8.decode(body!);
      b.puts++;
      return const S3Response(200, '');
    }
    final v = b.objects[key];
    return v == null ? const S3Response(404, '') : S3Response(200, v);
  }

  @override
  void close() {}
}

/// انتقالی که هر PUT را با خطا رد می‌کند (شبیه‌سازی «نوشتن ناموفق»؛ خواندن عبور می‌کند).
final class PutFailsS3 implements S3Transport {
  PutFailsS3(this.inner);
  final S3Transport inner;
  int putAttempts = 0;

  @override
  Future<S3Response> send(
    String method,
    Uri url,
    Map<String, String> headers, [
    List<int>? body,
  ]) async {
    if (method == 'PUT') {
      putAttempts++;
      throw const S3Failure('جعلی: نوشتن در صندوقچه رد شد.');
    }
    return inner.send(method, url, headers, body);
  }

  @override
  void close() => inner.close();
}

final _t0 = DateTime.utc(2026, 11, 13, 8);

S3Settings _s3() => S3Settings(
  endpoint: normalizeS3Endpoint('s3.ir-central1.arvanstorage.ir')!,
  accessKey: 'ak-test-1',
  secretKey: 'sk-test-0123456789',
  bucket: 'payesh-madrese',
);

final class Device {
  Device(
    this.login, {
    MemBucket? bucket,
    FakeSecureStore? store,
    Duration syncTimeout = const Duration(seconds: 8),
    S3Transport Function(MemBucket)? transport,
  }) : secure = store ?? FakeSecureStore(),
       bucket = bucket ?? MemBucket() {
    platform = LocalPlatform(
      secure: secure,
      s3Factory: () => (transport ?? MemS3.new)(this.bucket),
      now: () => _t0,
      syncTimeout: syncTimeout,
    );
    api = OwnerApi(
      origin: Uri.parse('https://local.payesh.invalid'),
      http: platform,
      now: () => _t0,
    );
    api.restoreSession(platform.signIn(login));
  }
  final String login;
  final FakeSecureStore secure;
  final MemBucket bucket;
  late final LocalPlatform platform;
  late final OwnerApi api;
}

/// پاکت معتبر مهرشده با Secret پیشین (دادهٔ کاملاً ساختگی).
Future<String> _oldPacket({
  int rev = 5,
  String plaintext = '{"v":1,"rev":5}',
}) async => jsonEncode(
  await sealBox(
    secret: 'sk-old-secret-000',
    salt: platformStateSalt,
    kind: platformStateKind,
    rev: rev,
    plaintext: plaintext,
  ),
);

/// پاکتِ حاوی یک مدرسهٔ ساختگی با rev = ۵ ثانیه بعد از _t0 (تازه‌تر از بذر محلی).
Future<String> _oldPacketWithSchool() => _oldPacket(
  rev: 1794556805000,
  plaintext: jsonEncode({
    'v': 1,
    'rev': 1794556805000,
    'schools': [
      {'tenant_id': 't-old', 'display_name': 'مدرسهٔ پیشین', 'slug': 'old'},
    ],
  }),
);

Future<Map<String, Object?>> _dbState(Device d) async =>
    ((await d.api.healthSummary()).body!['database']! as Map<String, Object?>);

void main() {
  group('بازیابی و چرخش Secret — «خطا ≠ نبود» (§۳ دستور مالک ۲۰۲۶-۱۲-۰۸)', () {
    test('۱) نبودِ قطعی خود شیء (404) حین بازیابی: false، بدون هیچ PUT و بدون ساخت پاکت', () async {
      final bucket = MemBucket();
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      await a.api
          .healthSummary(); // بذرِ نصب تازه روی صندوقچهٔ واقعاً خالی مجاز است
      final key = platformObjectKey('ak-test-1');
      expect(
        bucket.objects[key],
        isNotNull,
        reason: 'پیش‌شرط: بذر فرستاده شده',
      );
      bucket.objects.remove(key); // تنها «نبودِ» مجاز: خودِ شیء 404 می‌دهد
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isFalse, reason: 'شیئی برای بازیابی نیست؛ بازیابی رخ نداده');
      expect(
        bucket.puts,
        puts,
        reason: 'بازیابیِ نبود، هیچ پاکت تازه‌ای نمی‌سازد',
      );
      expect(bucket.objects[key], isNull, reason: 'صندوقچه خالی می‌ماند');
    });

    test('۲) JSON نامعتبر در صندوقچه حین بازیابی: false و شیء خراب دست‌نخورده (خرابی، نبود نیست)', () async {
      final bucket = MemBucket();
      bucket.objects[platformObjectKey('ak-test-1')] = '{not json';
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = await _dbState(a);
      expect(db['state'], 'error', reason: 'JSON خراب نبودِ شیء نیست');
      expect('${db['error']}', contains('خراب'));
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isFalse, reason: 'JSON خراب قابل بازیابی نیست و نبود هم نیست');
      expect(bucket.puts, puts, reason: 'شیء خراب بازنویسی نمی‌شود');
      expect(bucket.objects[platformObjectKey('ak-test-1')], '{not json');
      expect((await _dbState(a))['state'], 'error');
    });

    test('۳) پاکت سالم اما محتوای رمزگشایی‌شدهٔ نامعتبر (schema خراب) حین بازیابی: false، بدون PUT', () async {
      final bucket = MemBucket();
      final oldSealed = await _oldPacket(plaintext: '"just a string"');
      bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = await _dbState(a);
      expect(db['state'], 'error');
      expect(
        '${db['error']}',
        contains('Secret'),
        reason:
            'در خواندن معمولی، پاکتِ Secret دیگر قبل از دیدن محتوا رد می‌شود',
      );
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isFalse, reason: 'کلید پیشین درست است اما schema معتبر ندارد');
      expect(bucket.puts, puts, reason: 'محتوای نامعتبر بازنویسی نمی‌شود');
      expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
    });

    test('۴) بازیابی با کلید پیشین نادرست (روی پاکت مهرشده با Secret فعلی): false، بدون هیچ نوشتن', () async {
      final bucket = MemBucket();
      bucket.objects[platformObjectKey('ak-test-1')] = jsonEncode(
        await sealBox(
          secret: 'sk-test-0123456789', // Secret فعلیِ تنظیمات
          salt: platformStateSalt,
          kind: platformStateKind,
          rev: 5,
          plaintext: '{"v":1,"rev":5}',
        ),
      );
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      expect((await _dbState(a))['state'], 'synced');
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isFalse, reason: 'کلید پیشین نادرست هیچ گواه مالکیت نمی‌دهد');
      expect(
        bucket.puts,
        puts,
        reason: 'تلاش بازیابی ناموفق، هیچ نوشتن نمی‌کند',
      );
    });

    test(
      '۵) 429 حین خواندن در بازیابی: false، بدون PUT، شیء دست‌نخورده',
      () async {
        final bucket = MemBucket();
        final oldSealed = await _oldPacket();
        bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        expect((await _dbState(a))['state'], 'error');
        final puts = bucket.puts;
        bucket.getStatus = 429;
        final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
        expect(ok, isFalse, reason: '429 نبودِ شیء نیست؛ بازیابی رد می‌شود');
        expect(bucket.puts, puts, reason: 'با محدودیت نرخ، هیچ نوشتن نمی‌شود');
        expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
      },
    );

    test(
      '۶) 500 حین خواندن در بازیابی: false، بدون PUT، شیء دست‌نخورده',
      () async {
        final bucket = MemBucket();
        final oldSealed = await _oldPacket();
        bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        expect((await _dbState(a))['state'], 'error');
        final puts = bucket.puts;
        bucket.getStatus = 500;
        final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
        expect(ok, isFalse, reason: '5xx نبودِ شیء نیست؛ بازیابی رد می‌شود');
        expect(bucket.puts, puts, reason: 'با خطای سرور، هیچ نوشتن نمی‌شود');
        expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
      },
    );

    test(
      '۷) 403 مجوز حین خواندن در بازیابی: false، بدون PUT، شیء دست‌نخورده',
      () async {
        final bucket = MemBucket()..deny = 'ak-test-1';
        final oldSealed = await _oldPacket();
        bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        expect((await _dbState(a))['state'], 'error');
        final puts = bucket.puts;
        final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
        expect(
          ok,
          isFalse,
          reason: 'رد مجوز نبودِ شیء نیست؛ بازیابی رد می‌شود',
        );
        expect(bucket.puts, puts, reason: 'با رد مجوز، هیچ نوشتن نمی‌شود');
        expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
      },
    );

    test('۸) نبود صندوقچه (NoSuchBucket) حین بازیابی: false و بدون PUT (این هم نبودِ خود شیء نیست)', () async {
      final bucket = MemBucket()..bucketMissing = true;
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = await _dbState(a);
      expect(
        db['state'],
        'error',
        reason: 'نبود صندوقچه = نبودِ قطعیِ خودِ شیء نیست',
      );
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isFalse);
      expect(bucket.puts, 0, reason: 'حتی یک PUT هم مجاز نیست');
      expect(bucket.objects, isEmpty);
    });

    test('۹) شکست نوشتن در مهر دوبارهٔ بازیابی: false (موفقیت جعل نمی‌شود) و پاکت دوردست دست‌نخورده', () async {
      final bucket = MemBucket();
      final oldSealed = await _oldPacketWithSchool();
      bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
      final fails = PutFailsS3(MemS3(bucket));
      final a = Device('rezaa254', bucket: bucket, transport: (_) => fails);
      await _s3().save(a.secure);
      final db = await _dbState(a);
      expect(db['state'], 'error', reason: 'پاکت با Secret دیگر مهر شده است');
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(
        ok,
        isFalse,
        reason: 'مهر دوباره شکست خورد؛ هیچ موفقیت‌ای جعل نمی‌شود',
      );
      expect(fails.putAttempts, 1, reason: 'تلاش نوشتن رد شده است');
      expect((await _dbState(a))['state'], 'error', reason: 'نه synced');
      // دادهٔ دوردست بازنویسی نشده: پاکت قدیم هنوز با کلید پیشین باز می‌شود.
      final env = jsonDecode(
        bucket.objects[platformObjectKey('ak-test-1')]!,
      ) as Map<String, Object?>;
      final clear = await openBox(
        secret: 'sk-old-secret-000',
        salt: platformStateSalt,
        kind: platformStateKind,
        env: env,
      );
      expect(
        clear,
        contains('مدرسهٔ پیشین'),
        reason: 'پاکت دوردست دست‌نخورده ماند',
      );
    });

    test(
      '۱۰) مهلت خواندن حین بازیابی: false، بدون PUT، شیء دست‌نخورده',
      () async {
        final bucket = MemBucket();
        final oldSealed = await _oldPacket();
        bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
        final a = Device(
          'rezaa254',
          bucket: bucket,
          syncTimeout: const Duration(milliseconds: 80),
        );
        await _s3().save(a.secure);
        expect((await _dbState(a))['state'], 'error');
        final puts = bucket.puts;
        final gate = Completer<void>();
        bucket.getGate = gate;
        final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
        expect(
          ok,
          isFalse,
          reason: 'مهلتِ تمام‌شده نبودِ شیء نیست؛ بازیابی رد می‌شود',
        );
        gate.complete();
        expect(
          bucket.puts,
          puts,
          reason: 'با مهلتِ تمام‌شده، هیچ نوشتن نمی‌شود',
        );
        expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
      },
    );

    test('۱۱) پس از همگام‌سازی موفق، 429 در خواندن بعدی: خطا (نه synced) و بدون بازنویسی', () async {
      final bucket = MemBucket();
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      await a.api.healthSummary(); // بذر فرستاده شد؛ synced
      final key = platformObjectKey('ak-test-1');
      final before = bucket.objects[key]!;
      final puts = bucket.puts;
      bucket.getStatus = 429;
      final r = await a.platform.probe(timeout: const Duration(seconds: 10));
      expect(r.state, 'error', reason: '429 نبود نیست؛ synced جعل نمی‌شود');
      expect(bucket.objects[key], before, reason: 'شیء سالم بازنویسی نمی‌شود');
      expect(bucket.puts, puts, reason: 'پس از خواندن ناموفق، نوشتن نمی‌شود');
    });

    test('۱۲) کنترل مثبت هارنس: بازیابی درست با کلید پیشین succeed می‌شود و پاکت با Secret تازه باز می‌شود', () async {
      final bucket = MemBucket();
      bucket.objects[platformObjectKey('ak-test-1')] =
          await _oldPacketWithSchool();
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      expect((await _dbState(a))['state'], 'error');
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
      expect(ok, isTrue, reason: 'باز شدن پاکت با کلید پیشین = گواه مالکیت');
      expect(
        bucket.puts,
        puts + 1,
        reason: 'دقیقاً یک PUT: مهر دوباره با Secret فعلی',
      );
      final env = jsonDecode(
        bucket.objects[platformObjectKey('ak-test-1')]!,
      ) as Map<String, Object?>;
      final clear = await openBox(
        secret: 'sk-test-0123456789',
        salt: platformStateSalt,
        kind: platformStateKind,
        env: env,
      );
      expect(
        clear,
        contains('مدرسهٔ پیشین'),
        reason: 'محتوای تازه‌تر پیشین پذیرفته و با Secret فعلی مهر شده',
      );
      expect((await _dbState(a))['state'], 'synced');
    });
  });
}
