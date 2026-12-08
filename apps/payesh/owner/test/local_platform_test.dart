import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart' as hash;
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_owner/src/local/cloud_control.dart';
import 'package:payesh_owner/src/local/local_platform.dart';
import 'package:payesh_owner/src/local/s3_client.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_secure/payesh_secure.dart';

/// صندوقچهٔ درون‌حافظه: PUT/GET/List روی مسیر `/<bucket>/<key>` (امضا را بررسی نمی‌کند).
final class MemBucket {
  final objects = <String, String>{};
  int puts = 0;
  bool down = false;

  /// این Access Key را مثل آروان با SignatureDoesNotMatch رد کن (کلید/Secret نادرست).
  String? deny;

  /// وضعیت اجباری برای GET شیء (مثل 429/500) به‌جای پاسخ عادی.
  int? getStatus;

  /// صندوقچه اصلاً نیست: 404 با کد NoSuchBucket (متمایز از 404 خود شیء).
  bool bucketMissing = false;

  /// توقف GET شیء برای آزمون مسابقه (تنظیمات حین خواندن).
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
    if (b.down) throw const S3Failure('down');
    final d = b.deny;
    if (d != null && '${headers['authorization']}'.contains('Credential=$d/')) {
      return const S3Response(
        403,
        '<Error><Code>SignatureDoesNotMatch</Code></Error>',
      );
    }
    final segs = url.pathSegments;
    if (segs.length == 1 && method == 'GET') {
      final prefix = url.queryParameters['prefix'] ?? '';
      final keys = b.objects.keys.where((k) => k.startsWith(prefix));
      return S3Response(
        200,
        '<ListBucketResult>${keys.map((k) => '<Key>$k</Key>').join()}</ListBucketResult>',
      );
    }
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

final _t0 = DateTime.utc(2026, 11, 13, 8);

S3Settings _s3({
  String secret = 'sk-test-0123456789',
  String access = 'ak-test-1',
}) => S3Settings(
  endpoint: normalizeS3Endpoint('s3.ir-central1.arvanstorage.ir')!,
  accessKey: access,
  secretKey: secret,
  bucket: 'payesh-madrese',
);

final class Device {
  Device(
    this.login, {
    MemBucket? bucket,
    FakeSecureStore? store,
    DateTime Function()? now,
    EndpointChecker? checker,
    FleetFetcher? fleetFetch,
  }) : secure = store ?? FakeSecureStore(),
       bucket = bucket ?? MemBucket() {
    platform = LocalPlatform(
      secure: secure,
      s3Factory: () => MemS3(this.bucket),
      now: now ?? () => _t0,
      checker: checker,
      fleetFetch: fleetFetch,
    );
    api = OwnerApi(
      origin: Uri.parse('https://local.payesh.invalid'),
      http: platform,
      now: now ?? () => _t0,
    );
    api.restoreSession(platform.signIn(login));
  }
  final String login;
  final FakeSecureStore secure;
  final MemBucket bucket;
  late final LocalPlatform platform;
  late final OwnerApi api;
}

const _why = 'دلیل آزمایشی برای ثبت';

Future<String> _school(OwnerApi api, String slug) async {
  final r = await api.createSchool(
    provisionOpId: localOwnerSub('op-$slug'),
    slug: slug,
    displayName: 'هنرستان $slug',
    managerName: 'مدیر $slug',
    planCode: 'basic',
    reason: _why,
  );
  expect(r.ok, isTrue, reason: r.message);
  expect(r.status, 201);
  return '${r.object('tenant')!['tenant_id']}';
}

/// همان بازسازی زنجیرهٔ هش سرور.
String _stable(Object? v) {
  if (v is Map) {
    final keys = v.keys.map((k) => '$k').toList()..sort();
    return '{${keys.map((k) => '${jsonEncode(k)}:${_stable(v[k])}').join(',')}}';
  }
  if (v is List) return '[${v.map(_stable).join(',')}]';
  return jsonEncode(v);
}

void main() {
  group('local platform: every section works without a platform server', () {
    test('fresh install: seeded plan + this owner; dashboard counts', () async {
      final d = Device('rezaa254');
      final r = await d.api.dashboard();
      expect(r.ok, isTrue);
      expect(r.object('dashboard'), {
        'subscriptions': 0,
        'plans': 1,
        'active_users': 1,
        'open_grants': 0,
      });
      final users = (await d.api.platformUsers()).list('users');
      expect(users.single['login_id'], 'rezaa254');
      expect(users.single['role'], 'platform_owner');
      expect(users.single['id'], localOwnerSub('rezaa254'));
      final plan = (await d.api.plans()).list('plans').single;
      expect(plan['code'], 'basic');
      expect(plan['max_users'], isNull, reason: 'بدون سقف');
      expect(plan['storage_mb'], isNull, reason: 'بدون سقف');
      final h = await d.api.healthSummary();
      expect(h.body!['mode'], 'local');
      expect(h.body!['configured'], isTrue);
      expect((h.body!['database']! as Map)['state'], 'not_configured');
    });

    test('schools: create (idempotent), limits, suspend, renew', () async {
      final d = Device('rezaa254');
      final tid = await _school(d.api, 'school-12');
      final again = await d.api.createSchool(
        provisionOpId: localOwnerSub('op-school-12'),
        slug: 'school-12',
        displayName: 'هنرستان school-12',
        managerName: 'مدیر',
        planCode: 'basic',
        reason: _why,
      );
      expect(again.status, 200);
      expect(again.body!['idempotent'], isTrue);
      final dup = await d.api.createSchool(
        provisionOpId: localOwnerSub('op-other'),
        slug: 'school-12',
        displayName: 'هنرستان',
        managerName: 'مدیر',
        planCode: 'basic',
        reason: _why,
      );
      expect(dup.status, 409);
      final badPlan = await d.api.createSchool(
        provisionOpId: localOwnerSub('op-3'),
        slug: 'school-13',
        displayName: 'هنرستان',
        managerName: 'مدیر',
        planCode: 'gold',
        reason: _why,
      );
      expect(badPlan.status, 400);
      expect(badPlan.message, contains('پلن'));
      final short = await d.api.createSchool(
        provisionOpId: localOwnerSub('op-4'),
        slug: 'school-14',
        displayName: 'هنرستان',
        managerName: 'مدیر',
        planCode: 'basic',
        reason: 'کوتاه',
      );
      expect(short.body!['error'], 'reason_too_short');

      final t = (await d.api.tenants()).list('tenants').single;
      expect(t['tenant_id'], tid);
      expect(t['display_name'], 'هنرستان school-12');
      expect(t['slug'], 'school-12');
      expect(t['status'], 'active');
      final lim = (await d.api.limits(tid)).object('limits')!;
      expect(lim['max_users'], isNull);
      expect(lim['storage_bytes'], isNull);
      expect((await d.api.usage(tid)).body!['usage'], isNull);

      expect((await d.api.suspendTenant(tid, _why)).ok, isTrue);
      final sub = (await d.api.subscriptions()).list('subscriptions').single;
      expect(sub['status'], 'suspended');
      final r = await d.api.renew('${sub['id']}', _why, 60);
      expect(r.ok, isTrue);
      final after = (await d.api.subscriptions()).list('subscriptions').single;
      expect(after['status'], 'active');
      expect(
        DateTime.parse('${after['ends_at']}'),
        _t0.add(const Duration(days: 90)),
      );
      expect((await d.api.call('DELETE', '/tenants/$tid')).status, 403);
      expect((await d.api.call('GET', '/tenants/$tid/content')).status, 403);
    });

    test('plans + operators', () async {
      final d = Device('rezaa254');
      expect(
        (await d.api.createPlan(
          code: 'gold',
          name: 'طلایی',
          storageMb: 2048,
          reason: _why,
        )).status,
        201,
      );
      expect(
        (await d.api.createPlan(
          code: 'gold',
          name: 'طلایی',
          storageMb: 1,
          reason: _why,
        )).status,
        409,
      );
      expect(
        (await d.api.createPlan(
          code: 'Bad Code',
          name: 'x',
          storageMb: 1,
          reason: _why,
        )).status,
        400,
      );
      final tid = await _school(d.api, 'school-gold');
      expect(tid, isNotEmpty);
      expect((await d.api.plans()).list('plans').map((p) => p['code']), [
        'basic',
        'gold',
      ]);
      expect(
        (await d.api.createUser('ops-1', 'platform_operator', _why)).status,
        201,
      );
      expect(
        (await d.api.createUser('ops-1', 'platform_operator', _why)).status,
        409,
      );
      expect((await d.api.createUser('x', 'root', _why)).status, 400);
      expect((await d.api.platformUsers()).list('users'), hasLength(2));
      // مالک درخواست مجوز پشتیبانی نمی‌دهد (چهارچشم): فقط تأیید
      final g = await d.api.requestGrant(
        tenantId: tid,
        scope: 'metadata',
        caseRef: 'C-1',
        reason: _why,
        schoolNotifiedAt: _t0,
        startsAt: _t0.add(const Duration(hours: 1)),
        hours: 2,
      );
      expect(g.body!['error'], 'role_forbidden');
      expect((await d.api.supportGrants()).list('grants'), isEmpty);
    });

    test('audit: same hash chain as the server, newest first', () async {
      final d = Device('rezaa254');
      await _school(d.api, 'school-a');
      final events = (await d.api.audit()).list('events');
      expect(events.map((e) => e['action']), [
        'tenant.activate',
        'tenant.provision',
      ]);
      var prev = '00' * 32;
      for (final e in events.reversed) {
        expect(e['previous_hash'], prev);
        final payload = {
          for (final k in [
            'event_id',
            'actor_id',
            'actor_ref',
            'action',
            'subject_type',
            'subject_ref',
            'tenant_id',
            'reason',
            'details',
          ])
            k: e[k],
        };
        final bytes = [
          for (var i = 0; i < prev.length; i += 2)
            int.parse(prev.substring(i, i + 2), radix: 16),
          ...utf8.encode(_stable(payload)),
        ];
        expect(e['event_hash'], hash.sha256.convert(bytes).toString());
        expect(e['actor_ref'], 'rezaa254');
        prev = '${e['event_hash']}';
      }
    });

    test('kept on this device across restarts (no database)', () async {
      final store = FakeSecureStore();
      final a = Device('rezaa254', store: store);
      await _school(a.api, 'school-keep');
      expect(store.values[platformStateKey], contains('school-keep'));
      final b = Device('rezaa254', store: store);
      expect((await b.api.tenants()).list('tenants'), hasLength(1));
    });

    test(
      'tokens: none / foreign / expired ⇒ 401; login route is not a backdoor',
      () async {
        final d = Device('rezaa254');
        final other = Device('rezaa254');
        final api = OwnerApi(
          origin: Uri.parse('https://local.payesh.invalid'),
          http: d.platform,
          now: () => _t0,
        );
        expect((await api.dashboard()).status, 401);
        api.restoreSession(other.platform.signIn('rezaa254'));
        expect((await api.dashboard()).status, 401);
        final l = await api.login(
          loginId: 'rezaa254',
          password: 'x',
          totp: '123456',
        );
        expect(l.ok, isFalse);
        d.platform.signOut();
        expect((await d.api.dashboard()).status, 401);
      },
    );
  });

  group('deletion: four eyes + 24 h, across two owner devices', () {
    test(
      'requester cannot approve; second owner approves; delay; execute',
      () async {
        var now = _t0;
        final bucket = MemBucket();
        final a = Device('owner-a', bucket: bucket, now: () => now);
        final b = Device('owner-b', bucket: bucket, now: () => now);
        for (final d in [a, b]) {
          await _s3().save(d.secure);
        }
        final tid = await _school(a.api, 'school-del');
        expect(
          (await a.api.requestDeletion(tid, _why)).status,
          201,
          reason: 'request',
        );
        expect(
          (await a.api.requestDeletion(tid, _why)).status,
          409,
          reason: 'one open request',
        );
        final req = (await a.api.tenantDeletions()).list('requests').single;
        final rid = '${req['id']}';
        expect(
          (await a.api.approveDeletion(rid, _why)).body!['error'],
          'four_eyes_required',
        );
        // دستگاه دوم همان داده را از صندوقچه می‌بیند و تأیید می‌کند
        final seen = (await b.api.tenantDeletions()).list('requests');
        expect(seen.single['id'], rid);
        final ap = await b.api.approveDeletion(rid, _why);
        expect(ap.ok, isTrue, reason: ap.message);
        now = now.add(const Duration(hours: 2));
        final early = await a.api.executeDeletion(rid, _why);
        expect(early.status, 409);
        expect(early.body!['error'], 'deletion_delay_pending');
        now = now.add(const Duration(hours: 23));
        final ex = await a.api.executeDeletion(rid, _why);
        expect(ex.ok, isTrue, reason: ex.message);
        final row = ex.object('request')!;
        expect(row['status'], 'executed');
        expect(row['data_destroyed'], isFalse);
        expect(
          DateTime.parse('${row['retain_until']}'),
          now.add(const Duration(days: 180)),
        );
        final sub = (await b.api.subscriptions()).list('subscriptions').single;
        expect(sub['status'], 'canceled');
      },
    );

    test('cancel needs a reason; closed request cannot be approved', () async {
      final d = Device('owner-a');
      final tid = await _school(d.api, 'school-c');
      expect(
        (await d.api.requestDeletion(tid, _why)).body!['request'],
        isNotNull,
      );
      final rid =
          '${(await d.api.tenantDeletions()).list('requests').single['id']}';
      expect(
        (await d.api.cancelDeletion(rid, 'کوتاه')).body!['error'],
        'reason_too_short',
      );
      expect((await d.api.cancelDeletion(rid, _why)).ok, isTrue);
      expect(
        (await d.api.call('POST', '/tenants/$tid/deletion-request', {
          'reason': _why,
          'confirm_tenant_id': 'other',
        })).body!['error'],
        'confirm_mismatch',
      );
    });
  });

  group('infrastructure', () {
    test('register, refuse raw credentials, metrics, change + approve, checks + alerts', () async {
      var now = _t0;
      var up = false;
      final d = Device(
        'rezaa254',
        now: () => now,
        checker: (e) async => up
            ? const CheckOutcome(ok: true, latencyMs: 12, statusCode: 200)
            : const CheckOutcome(ok: false, errorCode: 'connection_refused'),
      );
      final raw = await d.api.call('POST', '/infra/providers', {
        'code': 'arvan',
        'display_name': 'آروان',
        'kind': 'storage',
        'secret_key': 'abc',
        'reason': _why,
      });
      expect(raw.body!['error'], 'credentials_not_accepted');
      expect(
        (await d.api.infraAddProvider(
          code: 'arvan',
          displayName: 'آروان',
          kind: 'storage',
          credentialRef: 'plain',
          reason: _why,
        )).body!['error'],
        'credential_must_be_reference',
      );
      final p = await d.api.infraAddProvider(
        code: 'arvan',
        displayName: 'آروان',
        kind: 'storage',
        credentialRef: 'secret:ARVAN_KEY',
        reason: _why,
      );
      expect(p.status, 201);
      final pid = '${p.object('provider')!['id']}';
      final s = await d.api.infraAddService(
        providerId: pid,
        name: 'payesh-madrese',
        kind: 'storage',
        region: 'ir-central1',
        reason: _why,
      );
      final sid = '${s.object('service')!['id']}';
      expect(
        (await d.api.infraAddEndpoint(
          serviceId: sid,
          url: 'https://u:p@x.ir',
          checkKind: 'http',
          reason: _why,
        )).body!['error'],
        'invalid_endpoint',
      );
      final e = await d.api.infraAddEndpoint(
        serviceId: sid,
        url: 'https://s3.ir-central1.arvanstorage.ir/',
        checkKind: 'http',
        reason: _why,
      );
      final eid = '${e.object('endpoint')!['id']}';
      expect(
        (await d.api.infraRecordMetric(
          serviceId: sid,
          metric: 'usage_disk',
          unit: 'gb',
          value: 3,
          label: 'X',
          reason: _why,
        )).body!['error'],
        'label_required',
      );
      expect(
        (await d.api.infraRecordMetric(
          serviceId: sid,
          metric: 'usage_disk',
          unit: 'gb',
          value: 3,
          reason: _why,
        )).status,
        201,
      );
      var inf = await d.api.infra();
      final svc = inf.list('services').single;
      final m = (svc['metrics']! as Map)['usage_disk'] as Map;
      expect(m['value'], 3);
      expect(m['label'], 'M');
      expect(((svc['metrics']! as Map)['usage_cpu'] as Map)['label'], '?');
      expect(inf.list('providers').single['credential'], 'reference');
      expect(
        inf.list('endpoints').single['health'],
        containsPair('state', 'unknown'),
      );

      for (var i = 0; i < 3; i++) {
        final c = await d.api.infraCheck(eid);
        expect(c.ok, isTrue);
        expect((c.body!['check']! as Map)['ok'], isFalse);
        if (i < 2) {
          expect(
            (await d.api.infraCheck(eid)).body!['error'],
            'check_cooldown',
          );
        }
        now = now.add(const Duration(seconds: 31));
      }
      inf = await d.api.infra();
      expect(inf.list('open_alerts').single['kind'], 'endpoint_down');
      expect(
        inf.list('endpoints').single['health'],
        containsPair('state', 'down'),
      );
      up = true;
      final ok = await d.api.infraCheck(eid);
      expect((ok.body!['alert']! as Map)['closed'], isNotNull);
      expect((await d.api.infra()).list('open_alerts'), isEmpty);

      final ch = await d.api.infraRequestChange(
        action: 'disable_provider',
        targetId: pid,
        reason: _why,
      );
      expect(ch.status, 201);
      final cid = '${ch.object('change')!['id']}';
      expect((await d.api.infraApprove(cid, _why)).ok, isTrue);
      expect((await d.api.infraApprove(cid, _why)).status, 403);
      expect(
        (await d.api.infra()).list('providers').single['status'],
        'disabled',
      );
      final actions = (await d.api.audit())
          .list('events')
          .map((x) => x['action'])
          .toSet();
      expect(
        actions,
        containsAll([
          'infra.provider.register',
          'infra.alert.open',
          'infra.alert.close',
          'infra.change.approve',
        ]),
      );
    });
  });

  group('database (Arvan bucket): everything is kept there, sealed', () {
    test(
      'write sealed, second device reads the same, health shows synced',
      () async {
        final bucket = MemBucket();
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        await _school(a.api, 'school-cloud');
        final key = platformObjectKey('ak-test-1');
        expect(key, startsWith('payesh/platform/state-'));
        final env = jsonDecode(bucket.objects[key]!) as Map<String, Object?>;
        expect(env['kind'], platformStateKind);
        expect(bucket.objects[key], isNot(contains('school-cloud')));
        final clear = await openBox(
          secret: 'sk-test-0123456789',
          salt: platformStateSalt,
          kind: platformStateKind,
          env: env,
        );
        expect(clear, contains('school-cloud'));

        final b = Device('rezaa254', bucket: bucket);
        await _s3().save(b.secure);
        final t = (await b.api.tenants()).list('tenants');
        expect(t.single['slug'], 'school-cloud');
        final h = await b.api.healthSummary();
        final db = h.body!['database']! as Map;
        expect(db['state'], 'synced');
        expect(db['bucket'], 'payesh-madrese');
        expect(h.body!['school_servers'], 0);
      },
    );

    test('database connected later: existing data is uploaded', () async {
      var now = _t0;
      final bucket = MemBucket();
      final a = Device('rezaa254', bucket: bucket, now: () => now);
      await _school(a.api, 'school-later');
      expect(bucket.puts, 0);
      await _s3().save(a.secure);
      now = now.add(const Duration(seconds: 20));
      await a.api.dashboard();
      expect(bucket.objects[platformObjectKey('ak-test-1')], isNotNull);
      final s = await a.platform.syncNow();
      expect(s.state, 'synced');
    });

    test('wrong key / unreachable: error is shown, data still works locally, nothing overwritten', () async {
      final bucket = MemBucket();
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      await _school(a.api, 'school-x');
      final before = bucket.objects[platformObjectKey('ak-test-1')];
      bucket.deny = 'ak-bad';
      final b = Device('rezaa254', bucket: bucket);
      await _s3(access: 'ak-bad').save(b.secure);
      final h = await b.api.healthSummary();
      final db = h.body!['database']! as Map;
      expect(db['state'], 'error');
      expect('${db['error']}', isNotEmpty);
      final puts = bucket.puts;
      await _school(b.api, 'school-offline');
      expect(bucket.puts, puts, reason: 'بدون خواندن موفق، چیزی نوشته نمی‌شود');
      expect(bucket.objects[platformObjectKey('ak-test-1')], before);
      bucket.down = true;
      final c = Device('rezaa254', bucket: bucket);
      await _s3().save(c.secure);
      expect((await c.api.dashboard()).ok, isTrue);
      expect(
        ((await c.api.healthSummary()).body!['database']! as Map)['state'],
        'error',
      );
    });

    test('corrupt object in the bucket: error is shown, never "absent", never overwritten', () async {
      final bucket = MemBucket();
      bucket.objects[platformObjectKey('ak-test-1')] = '{not json';
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db['state'], 'error');
      expect('${db['error']}', contains('خراب'));
      final puts = bucket.puts;
      await _school(a.api, 'school-corrupt');
      expect(
        bucket.puts,
        puts,
        reason: 'دادهٔ خراب با حالت محلی بازنویسی نمی‌شود',
      );
      expect(bucket.objects[platformObjectKey('ak-test-1')], '{not json');
    });

    test(
      'valid envelope, wrong decrypted content: error, not overwritten',
      () async {
        final bucket = MemBucket();
        bucket.objects[platformObjectKey('ak-test-1')] = jsonEncode(
          await sealBox(
            secret: 'sk-test-0123456789',
            salt: platformStateSalt,
            kind: platformStateKind,
            rev: 7,
            plaintext: '"just a string"',
          ),
        );
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        final db = (await a.api.healthSummary()).body!['database']! as Map;
        expect(db['state'], 'error');
        expect('${db['error']}', contains('معتبر نیست'));
        final puts = bucket.puts;
        await _school(a.api, 'school-badclear');
        expect(bucket.puts, puts, reason: 'محتوای نامعتبر بازنویسی نمی‌شود');
      },
    );
  });

  group('پایلوت — منع بازنویسی و دقت خطاها', () {
    test('پاکت مهرشده با Secret دیگر: خطا، بدون synced، بدون هیچ PUT و بدون تغییر شیء', () async {
      final bucket = MemBucket();
      final oldSealed = jsonEncode(
        await sealBox(
          secret: 'sk-old-secret-000',
          salt: platformStateSalt,
          kind: platformStateKind,
          rev: 5,
          plaintext: jsonEncode({
            'v': 1,
            'rev': 5,
            'schools': [
              {
                'tenant_id': 't-old',
                'display_name': 'مدرسهٔ پیشین',
                'slug': 'old',
              },
            ],
          }),
        ),
      );
      bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(
        db['state'],
        'error',
        reason: 'ناخوانایی با کلید دیگر هرگز synced جعل نمی‌شود',
      );
      expect('${db['error']}', contains('Secret'));
      final puts = bucket.puts;
      await _school(a.api, 'school-key-mismatch');
      expect(bucket.puts, puts, reason: 'پاکتِ ناخوانا هرگز بازنویسی نمی‌شود');
      expect(
        bucket.objects[platformObjectKey('ak-test-1')],
        oldSealed,
        reason: 'محتوای صندوقچه دست‌نخورده می‌ماند',
      );
      final db2 = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db2['state'], 'error');
    });

    test('GET با 403 مجوز: خطا، بدون PUT', () async {
      final bucket = MemBucket()..deny = 'ak-test-1';
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db['state'], 'error');
      expect(bucket.puts, 0);
      await _school(a.api, 'school-403');
      expect(bucket.puts, 0, reason: 'با رد مجوز خواندن، نوشتن هم نمی‌شود');
    });

    test('GET با 429: خطا، بدون PUT', () async {
      final bucket = MemBucket()..getStatus = 429;
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db['state'], 'error');
      expect(bucket.puts, 0);
    });

    test(
      '404 باکت (NoSuchBucket) با 404 خود شیء یکی نیست: خطا، بدون PUT',
      () async {
        final bucket = MemBucket()..bucketMissing = true;
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        final db = (await a.api.healthSummary()).body!['database']! as Map;
        expect(
          db['state'],
          'error',
          reason: 'نبود صندوقچه = نبودِ قطعیِ خودِ شیء نیست',
        );
        expect(bucket.puts, 0);
      },
    );

    test(
      'قطع اتصال: خطا و بدون PUT؛ پس از وصل‌شدن، همگام‌سازی درست ادامه می‌یابد',
      () async {
        final bucket = MemBucket()..down = true;
        final a = Device('rezaa254', bucket: bucket);
        await _s3().save(a.secure);
        final db = (await a.api.healthSummary()).body!['database']! as Map;
        expect(db['state'], 'error');
        expect(bucket.puts, 0);
        await _school(a.api, 'school-offline');
        expect(bucket.puts, 0, reason: 'حین قطعی نوشتن نمی‌شود');
        bucket.down = false;
        final r = await a.platform.probe();
        expect(r.state, 'synced');
        expect(
          bucket.puts,
          1,
          reason: 'صندوقچه واقعاً خالی بود؛ حالا فرستاده می‌شود',
        );
      },
    );

    test('مهلت خواندن تمام می‌شود: خطا، بدون نوشتن تازه', () async {
      final bucket = MemBucket();
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      // اول بارگذاری کامل (بذر روی صندوقچهٔ واقعاً خالی مجاز است) و ثبت شمارش
      await a.api.healthSummary();
      final puts0 = bucket.puts;
      // حالا گیت برای GET سنجش
      final gate = Completer<void>();
      bucket.getGate = gate;
      final p = a.platform.probe(timeout: const Duration(milliseconds: 60));
      await p.timeout(const Duration(seconds: 10));
      gate.complete();
      expect(
        bucket.puts,
        puts0,
        reason: 'مهلت خواندن ⇒ هیچ نوشتن تازه‌ای انجام نمی‌شود',
      );
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db['state'], 'error');
    });

    test(
      'تغییر Secret حین GET: نتیجهٔ هدف کهنه اعمال و فرستاده نمی‌شود',
      () async {
        final bucket = MemBucket();
        bucket.objects[platformObjectKey('ak-test-1')] = jsonEncode(
          await sealBox(
            secret: 'sk-ancient-secret',
            salt: platformStateSalt,
            kind: platformStateKind,
            rev: 5,
            plaintext: '{"v":1,"rev":5}',
          ),
        );
        final store = FakeSecureStore();
        await store.write(
          platformStateKey,
          jsonEncode({
            'v': 1,
            'rev': 9,
            'schools': [
              {
                'tenant_id': 't-local',
                'display_name': 'مدرسهٔ محلی',
                'slug': 'loc',
              },
            ],
          }),
        );
        final gate = Completer<void>();
        bucket.getGate = gate;
        final a = Device('rezaa254', bucket: bucket, store: store);
        await _s3().save(a.secure);
        final p = a.platform.probe(timeout: const Duration(seconds: 10));
        await S3Settings(
          endpoint: normalizeS3Endpoint('s3.ir-central1.arvanstorage.ir')!,
          accessKey: 'ak-test-1',
          secretKey: 'sk-changed-midflight',
          bucket: 'payesh-madrese',
        ).save(a.secure);
        bucket.getGate = null;
        gate.complete();
        final r = await p.timeout(const Duration(seconds: 10));
        expect(
          bucket.puts,
          0,
          reason: 'هیچ شاخه‌ای نباید در این مسابقه PUT کور بزند',
        );
        expect(r.state, 'error');
      },
    );
  });

  test('پس از چرخش Secret، بازیابی صریح با کلید پیشین: گواهِ باز شدن، پذیرش محتوای تازه‌تر و مهر دوباره با کلید تازه', () async {
    final bucket = MemBucket();
    bucket.objects[platformObjectKey('ak-test-1')] = jsonEncode(
      await sealBox(
        secret: 'sk-old-secret-000',
        salt: platformStateSalt,
        kind: platformStateKind,
        rev: 1794556805000,
        plaintext: jsonEncode({
          'v': 1,
          'rev': 1794556805000,
          'schools': [
            {
              'tenant_id': 't-old',
              'display_name': 'مدرسهٔ پیشین',
              'slug': 'old',
            },
          ],
        }),
      ),
    );
    final a = Device('rezaa254', bucket: bucket);
    await _s3().save(a.secure);
    // قبل از بازیابی: خطا و بدون نوشتن
    final db = (await a.api.healthSummary()).body!['database']! as Map;
    expect(db['state'], 'error');
    final puts = bucket.puts;
    final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
    expect(ok, isTrue, reason: 'کلید پیشین پاکت را باز کرد — گواهِ مالکیت');
    expect(bucket.puts, puts + 1, reason: 'مهر دوباره با Secret فعلی');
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
      reason: 'محتوای تازه‌ترِ پیشین پذیرفته شد',
    );
    final db2 = (await a.api.healthSummary()).body!['database']! as Map;
    expect(db2['state'], 'synced');
  });

  test('چرخش کلید روی همان دستگاه (محلی جلوتر است): مهر دوباره با کلید تازه و بدون از دست رفتن کار محلی', () async {
    final bucket = MemBucket();
    final store = FakeSecureStore();
    await store.write(
      platformStateKey,
      jsonEncode({
        'v': 1,
        'rev': 1794556810000,
        'schools': [
          {
            'tenant_id': 't-local',
            'display_name': 'مدرسهٔ محلی',
            'slug': 'loc',
          },
        ],
      }),
    );
    bucket.objects[platformObjectKey('ak-test-1')] = jsonEncode(
      await sealBox(
        secret: 'sk-old-secret-000',
        salt: platformStateSalt,
        kind: platformStateKind,
        rev: 1794556805000,
        plaintext: '{"v":1,"rev":1794556805000}',
      ),
    );
    final a = Device('rezaa254', bucket: bucket, store: store);
    await _s3().save(a.secure);
    final db = (await a.api.healthSummary()).body!['database']! as Map;
    expect(db['state'], 'error');
    final ok = await a.platform.recoverRemoteState('sk-old-secret-000');
    expect(ok, isTrue);
    final env = jsonDecode(
      bucket.objects[platformObjectKey('ak-test-1')]!,
    ) as Map<String, Object?>;
    final clear = await openBox(
      secret: 'sk-test-0123456789',
      salt: platformStateSalt,
      kind: platformStateKind,
      env: env,
    );
    expect(clear, contains('مدرسهٔ محلی'), reason: 'کار محلیِ جلوتر حفظ شد');
  });

  test(
    'بازیابی با کلید نادرست: رد صریح، بدون هیچ تغییری در وضعیت یا صندوقچه',
    () async {
      final bucket = MemBucket();
      final oldSealed = jsonEncode(
        await sealBox(
          secret: 'sk-old-secret-000',
          salt: platformStateSalt,
          kind: platformStateKind,
          rev: 5,
          plaintext: '{"v":1,"rev":5}',
        ),
      );
      bucket.objects[platformObjectKey('ak-test-1')] = oldSealed;
      final a = Device('rezaa254', bucket: bucket);
      await _s3().save(a.secure);
      final puts = bucket.puts;
      final ok = await a.platform.recoverRemoteState('sk-also-wrong');
      expect(ok, isFalse);
      expect(bucket.puts, puts, reason: 'بدون هیچ نوشتن');
      expect(bucket.objects[platformObjectKey('ak-test-1')], oldSealed);
      final db = (await a.api.healthSummary()).body!['database']! as Map;
      expect(db['state'], 'error');
    },
  );

  test('owner id is stable per login id (same on every device)', () {
    expect(localOwnerSub('rezaa254'), localOwnerSub(' rezaa254 '));
    expect(localOwnerSub('rezaa254'), isNot(localOwnerSub('other')));
    expect(
      RegExp(
        r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
      ).hasMatch(localOwnerSub('rezaa254')),
      isTrue,
    );
    expect(controlKid('ak-test-1'), hasLength(16));
  });

  group('local fleet monitor proxy (read-only, owner-only, fail-soft)', () {
    // fetch ساختگی: هر مسیر /api/fleet… را با بدنهٔ از پیش تعیین‌شده پاسخ می‌دهد
    // و توکن ارسالی را ثبت می‌کند تا مطمئن شویم هدر مالک پاس شده است.
    FleetFetcher fakeFetch({
      int status = 200,
      Map<String, Object?>? body,
      List<Uri>? seen,
      List<String>? seenTokens,
    }) => (url, headers) async {
      seen?.add(url);
      final t = headers['x-payesh-owner'];
      if (t != null) seenTokens?.add(t);
      return FleetHttp(status: status, body: body);
    };

    test(
      'no token yet: configured=false with guidance, panel never breaks',
      () async {
        final d = Device('rezaa254');
        final r = await d.api.fleetSummary();
        expect(r.status, 200);
        final b = r.body!;
        expect(b['ok'], isTrue);
        expect(b['configured'], isFalse);
        expect(b['reachable'], isFalse);
        expect(b['source'], 'local');
        expect('${b['detail']}', contains('پایش ناوگان'));
        // شکل ثابت باقی می‌ماند (summary خالی) تا ویجت سلامت نشکند
        expect((b['summary'] as Map)['schools_total'], 0);
      },
    );

    test(
      'saved token: live fleet data passes through with owner header',
      () async {
        final seen = <Uri>[];
        final seenTokens = <String>[];
        final d = Device(
          'rezaa254',
          fleetFetch: fakeFetch(
            body: {
              'ok': true,
              'v': 2,
              'kpi': {'schools_total': 30, 'schools_online': 28},
            },
            seen: seen,
            seenTokens: seenTokens,
          ),
        );
        await MonitorSettings(
          url: Uri.parse('https://monitor.payeshschool.ir'),
          token: 'tok-owner-1',
        ).save(d.secure);

        final r = await d.api.fleetReport();
        expect(r.status, 200);
        final b = r.body!;
        expect(b['ok'], isTrue);
        expect(b['configured'], isTrue);
        expect(b['reachable'], isTrue);
        expect(b['source'], 'cloudflare-monitor');
        expect((b['kpi'] as Map)['schools_total'], 30);
        // درخواست به مسیر درست و با توکن مالک رفته است
        expect(seen.single.path, '/api/fleet/report');
        expect(seenTokens.single, 'tok-owner-1');
      },
    );

    test(
      'monitor down/unreachable: reachable=false with empty body (fail-soft)',
      () async {
        final d = Device(
          'rezaa254',
          fleetFetch: fakeFetch(status: 0), // شبکه/DNS/تایم‌اوت
        );
        await MonitorSettings(
          url: Uri.parse('https://monitor.payeshschool.ir'),
          token: 'tok',
        ).save(d.secure);

        final r = await d.api.fleetSummary();
        expect(r.status, 200, reason: 'پروکسی هرگز 5xx نمی‌دهد؛ پنل نشکند');
        final b = r.body!;
        expect(b['ok'], isTrue);
        expect(b['configured'], isTrue);
        expect(b['reachable'], isFalse);
        expect(b['error'], 'monitor_unreachable');
        expect((b['summary'] as Map)['schools_total'], 0);
      },
    );

    test(
      'bad token (401): still 200 + reachable=false, error surfaced',
      () async {
        final d = Device('rezaa254', fleetFetch: fakeFetch(status: 401));
        await MonitorSettings(
          url: Uri.parse('https://monitor.payeshschool.ir'),
          token: 'wrong',
        ).save(d.secure);
        final b = (await d.api.fleetSummary()).body!;
        expect(b['configured'], isTrue);
        expect(b['reachable'], isFalse);
        expect(b['status'], 401);
      },
    );

    test('query params forwarded (history/events)', () async {
      final seen = <Uri>[];
      final d = Device(
        'rezaa254',
        fleetFetch: fakeFetch(
          body: {'ok': true, 'buckets': <Object?>[]},
          seen: seen,
        ),
      );
      await MonitorSettings(
        url: Uri.parse('https://monitor.payeshschool.ir'),
        token: 'tok',
      ).save(d.secure);

      await d.api.fleetHistory('sim-07', hours: 48);
      await d.api.fleetEvents(limit: 25);
      expect(seen[0].path, '/api/fleet/history');
      expect(seen[0].queryParameters, {'school_id': 'sim-07', 'hours': '48'});
      expect(seen[1].path, '/api/fleet/events');
      expect(seen[1].queryParameters, {'limit': '25'});
    });

    test('blank stored token decodes to null (configured=false)', () {
      expect(
        MonitorSettings.decode('{"v":1,"url":"https://x","token":"  "}'),
        isNull,
      );
      expect(
        MonitorSettings.decode('{"v":1,"token":"t"}')?.url.host,
        isNotEmpty,
      );
      expect(MonitorSettings.decode('garbage'), isNull);
      expect(MonitorSettings.decode(null), isNull);
    });
  });
}
