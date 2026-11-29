// سرور کمکیِ همین دستگاه در برنامه: شناسهٔ پایدار، «توقف موقت» و پیروی از تنظیمات دیتابیس.
// پیش‌فرض: روشن. تا وقتی برنامه باز است (حتی کوچک‌شده) کار می‌کند.

import 'dart:async';

import 'package:payesh_secure/payesh_secure.dart';

import '../infra/infra_policy.dart';
import '../infra/load_route.dart';
import '../local/local_platform.dart' show defaultEndpointCheck;
import '../local/s3_client.dart';
import '../power/activity.dart';
import '../update/owner_update.dart';
import 'helper_box.dart';
import 'helper_jobs.dart';
import 'helper_node.dart';
import 'host_cpu.dart';

abstract final class HelperKeys {
  static const String id = 'owner.helper.id';
  static const String paused = 'owner.helper.paused';

  /// ردیف ۱۷۸: سقف درصد پردازش سرور کمکیِ همین سیستم (نبود ⇒ بدون سقف محلی).
  static const String cpu = 'owner.helper.cpu';
}

final class OwnerHelperService {
  OwnerHelperService({
    required this.secure,
    S3Transport Function()? transport,
    S3Transport Function()? bigTransport,
    DateTime Function()? now,
    this.sleep,
    EndpointProbe? probe,
    this.autoStart = true,
    this.slots,
    ExternalProbe? externalProbe,
    CpuCap? cap,
  }) : cap = cap ?? CpuCap.instance,
       transport = transport ?? IoS3Transport.new,
       _now = now ?? DateTime.now {
    policy = InfraPolicyStore(
      secure: secure,
      transport: this.transport,
      now: _now,
    );
    router = LoadRouter(
      policy: () => (mode: policy.value.mode, external: policy.value.external),
      helpersOnline: _helpersAvailable,
      probe: externalProbe ?? _probeExternal,
      busy: _nodeBusy,
      now: _now,
      store: secure,
    );
    executor = JobExecutor(
      transport: this.transport,
      bigTransport: bigTransport,
      now: _now,
      probe: probe,
    );
  }

  final SecureStore secure;
  final S3Transport Function() transport;
  final bool autoStart;
  final DateTime Function() _now;
  final Sleeper? sleep;
  final int? slots;
  late final JobExecutor executor;

  /// ردیف ۱۹۱: سقف قطعی درصد پردازندهٔ همین برنامه (ویندوز: Job Object).
  final CpuCap cap;

  /// سیاست زیرساخت مالک: «پردازش کمکی» و زیرساخت‌های غیرفعال (ردیف ۱۳۱).
  late final InfraPolicyStore policy;

  /// مسیر بار همین پنل (ردیف ۱۵۳): کِی سیستم‌های کمکی به کار گرفته شوند.
  late final LoadRouter router;
  HelperNode? _node;
  S3Settings? _s3;
  final _ready = Completer<void>();

  HelperNode? get node => _node;
  S3Settings? get s3 => _s3;
  Future<void> get ready => _ready.future;

  /// یک بار در شروع برنامه.
  Future<void> init() async {
    if (_node != null) return;
    var id = await _read(HelperKeys.id);
    if (id == null || !helperIdRe.hasMatch(id)) {
      id = randomHex(8);
      await _write(HelperKeys.id, id);
    }
    final n = HelperNode(
      helperId: id,
      transport: transport,
      executor: executor,
      now: _now,
      sleep: sleep,
      version: ownerBuild > 0 ? 'build $ownerBuild' : 'dev',
      slots: slots,
      // ردیف ۱۷۷: سقف درصد CPU مالک ⇒ تعداد کارهای هم‌زمان (null ⇒ پیش‌فرض قدیمی)
      // ردیف ۱۷۸: کمترینِ سقف همین سیستم و سقف کلی «کنترل پردازش»
      slotsFor: slots != null ? null : () => slotsForCpu(effectiveCpu),
      restFor: (work) => restForCpu(work, effectiveCpu),
      processingPaused: () => policy.value.procPaused,
      // ردیف ۱۹۱: مسیر بار سیستم‌های کمکی را خواست ⇒ صف کارها بی‌درنگ خوانده می‌شود
      urgent: () => router.state.helpersActive,
      // ردیف ۱۵۳: حالت «فقط دیتابیس» یا کلید خاموشِ همین سیستم ⇒ کار دیگران را برنمی‌دارد؛
      // ردیف ۱۷۷: «توقف پردازش» مالک هم همین‌طور
      acceptWork: () => policy.value.helpers && policy.value.helperOn(id!),
    );
    _node = n;
    // روشن/خاموش یا توقف همین سیستم کمکی همان لحظه در داشبورد منعکس شود.
    n.changes.listen((_) => unawaited(router.refreshNow()));
    // ردیف ۱۷۷: «توقف پردازش» به همهٔ کارهای پس‌زمینهٔ همین پنل هم می‌رسد (PacedTimer.heavy)
    // ردیف ۱۹۱: «توقف» همین سیستم هم (پشتیبان خودکار، نگهبان، سنجش حجم و صف کارها)؛ و سقف
    // درصد با Job Object ویندوز قطعی می‌شود
    policy.addListener(_follow);
    _follow();
    await policy.loadCache();
    if (await _read(HelperKeys.paused) == '1') await n.setPaused(true);
    _localCpu = _parseCpu(await _read(HelperKeys.cpu));
    _follow();
    await reload();
    if (autoStart) {
      n.start();
      policy.start();
      router.start();
    }
    if (!_ready.isCompleted) _ready.complete();
  }

  /// پس از ذخیره/پاک کردن تنظیمات دیتابیس.
  Future<void> reload() async {
    try {
      _s3 = await S3Settings.load(secure);
    } on Object {
      _s3 = null;
    }
    final s = _s3;
    _node?.configure(s == null || s.bucket.isEmpty ? null : s);
    policy.configure(s);
    unawaited(policy.refresh());
  }

  int? _localCpu;

  /// همین سیستم با دست «توقف» شده یا «توقف پردازش» کلی روشن است.
  bool get stopped => policy.value.procPaused || (_node?.paused ?? false);

  void _follow() {
    OwnerActivity.instance.setProcessingPaused(stopped);
    cap.set(effectiveCpu);
    // هماهنگی لحظه‌ای: هر تغییر سیاست/وضعیت همین لحظه در مسیر اتصال و سلامت
    // دیده شود، نه حداکثر ۳۰ ثانیه بعد (شمارش دوره‌ای کمکی‌ها).
    unawaited(router.refreshNow());
  }

  /// ردیف ۱۷۸: سقف درصد پردازش سرور کمکیِ همین سیستم (null ⇒ بدون سقف محلی).
  int? get localCpu => _localCpu;

  /// سقفی که واقعاً اعمال می‌شود: کمترینِ سقف همین سیستم و سقف کلی «کنترل پردازش».
  int? get effectiveCpu => minCpu(_localCpu, policy.value.cpuPercent);

  static int? _parseCpu(String? v) {
    final n = int.tryParse(v ?? '');
    if (n == null || n >= 100) return null;
    return n.clamp(minCpuPercent, 99);
  }

  /// ردیف ۱۷۸: تنظیم سقف پردازش همین سیستم (null یا ۱۰۰ ⇒ بدون سقف؛ ماندگار).
  Future<void> setLocalCpu(int? pct) async {
    _localCpu = _parseCpu(pct?.toString());
    if (_localCpu == null) {
      try {
        await secure.delete(HelperKeys.cpu);
      } on Object {
        // بی‌اهمیت
      }
    } else {
      await _write(HelperKeys.cpu, '$_localCpu');
    }
    _follow();
    _node?.refresh();
  }

  /// ردیف ۱۷۸: «شروع» در کارت پردازش کمکی — هر چه جلوی کار همین سیستم را گرفته باز می‌شود:
  /// توقف همین سیستم، «توقف پردازش» کلی، خاموشی پردازش کمکی (حالت «فقط دیتابیس» ⇒ حالت
  /// سیستم‌های کمکی) و کلید خاموش همین سیستم.
  Future<void> startHelper() async {
    await setPaused(false);
    final v = policy.value;
    if (v.procPaused) await policy.setProcessing(paused: false);
    if (!policy.value.helpers) await policy.setHelpers(true);
    final id = _node?.helperId;
    if (id != null && !policy.value.helperOn(id)) {
      await policy.setHelperOn(id, true);
    }
    _node?.refresh();
  }

  Future<void> setPaused(bool v) async {
    if (v) {
      await _write(HelperKeys.paused, '1');
    } else {
      try {
        await secure.delete(HelperKeys.paused);
      } on Object {
        // بی‌اهمیت
      }
    }
    await _node?.setPaused(v);
    _follow();
  }

  /// ردیف ۲۱۳: برآورد انتظار (کمکی در برابر محلی) برای کارهایی که مالک منتظرشان است.
  final WaitEstimator waitEstimator = WaitEstimator();

  /// فرستادن یک کار: همین دستگاه؛ سرور کمکیِ دیگر فقط هنگام نیاز.
  Future<JobOutcome> submit(
    String kind, [
    Map<String, Object?> params = const {},
  ]) async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) {
      throw const S3Failure('اول دیتابیس را در همین صفحه تنظیم و ذخیره کنید.');
    }
    final r = await submitJob(
      s3: s,
      transport: transport,
      executor: executor,
      kind: kind,
      params: params,
      selfHelperId: _node?.helperId,
      now: _now,
      sleep: sleep,
      helpersOn: policy.value.helpers,
      // همین دستگاه پر است یا مسیر بار سیستم‌های کمکی را به کار گرفته ⇒ نیاز به سرور کمکی
      busy: () => _nodeBusy() || router.state.helpersActive,
      helperAllowed: policy.value.helperOn,
      estimator: waitEstimator,
    );
    _node?.noteSubmitted(kind, r);
    return r;
  }

  /// ردیف ۱۹۸-U4: کار پس‌زمینهٔ خود پنل با حساب پردازش کمکی همین سیستم: «توقف» ⇒ اجرا نمی‌شود
  /// (false)؛ وگرنه اجرا، ثبت در «انجام‌شده» و فهرست کارها، و رعایت سقف پردازش (true).
  Future<bool> runLocalJob(String kind, Future<void> Function() work) async {
    final n = _node;
    if (stopped || n == null || !n.configured) return false;
    final sw = Stopwatch()..start();
    var ok = false;
    try {
      await work();
      ok = true;
    } on Object {
      ok = false;
    }
    n.noteLocalWork(kind, ok: ok, ms: sw.elapsedMilliseconds);
    return true;
  }

  bool _nodeBusy() {
    final n = _node;
    return n != null && n.activeJobs >= n.slots;
  }

  /// سیستم‌های کمکیِ فعال و روشن به‌جز همین دستگاه (برای مسیر بار).
  Future<int?> _helpersAvailable() async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) return null;
    final at = _now();
    final list = await helpers();
    final online = list
        .where((h) => h.onlineAt(at) && policy.value.helperOn(h.helperId))
        .toList();
    final others = online.where((h) => h.helperId != _node?.helperId).length;
    // کارت «مسیر اتصال کاربران»: مجری‌های آنلاین به تفکیک کلاس
    // (owner / school / cloudflare / actions) از همان حضور ثبت‌شده.
    final counts = <String, int>{};
    for (final h in online) {
      if (h.helperId == _node?.helperId && !selfHelping) continue;
      counts[h.cls] = (counts[h.cls] ?? 0) + 1;
    }
    if (selfHelping && !online.any((h) => h.helperId == _node?.helperId)) {
      counts['owner'] = (counts['owner'] ?? 0) + 1;
    }
    router.executorsByClass = counts;
    // ردیف ۱۹۱: پردازش کمکیِ خودِ همین سیستم هم (اگر روشن است) کمک حساب می‌شود
    return others + (selfHelping ? 1 : 0);
  }

  /// ردیف ۱۹۱: پردازش کمکی همین سیستم روشن است و می‌تواند به کمک بیاید.
  bool get selfHelping {
    final n = _node;
    final v = policy.value;
    return n != null &&
        n.configured &&
        !stopped &&
        v.helpers &&
        v.helperOn(n.helperId);
  }

  static Future<({bool ok, int ms})> _probeExternal(Uri url) async {
    final r = await defaultEndpointCheck({'url': url.toString()});
    return (ok: r.ok, ms: r.latencyMs ?? 0);
  }

  Future<List<HelperPresence>> helpers() async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) return const [];
    final t = transport();
    try {
      return await readHelpers(s, t);
    } finally {
      t.close();
    }
  }

  /// ردیف ۲۱۰ — وضعیت یکپارچهٔ صف کارها برای پنل (بدون محتوای کارها).
  Future<HelperQueueStatus> queueStatus() async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) {
      throw const S3Failure('اول دیتابیس را در همین صفحه تنظیم و ذخیره کنید.');
    }
    final t = transport();
    try {
      return await readQueueStatus(s, t, now: _now);
    } finally {
      t.close();
    }
  }

  /// ردیف ۲۰۹ — صدور توکن اختصاصی مدرسه از کلید صندوقچهٔ همین پنل.
  /// کلید صندوقچه هرگز داده نمی‌شود؛ فقط توکن مشتق‌شدهٔ همان مدرسه برمی‌گردد.
  String issueSchoolToken(String schoolId) {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) {
      throw const S3Failure('اول دیتابیس را در همین صفحه تنظیم و ذخیره کنید.');
    }
    final id = schoolId.trim();
    if (!schoolIdRe.hasMatch(id)) {
      throw const S3Failure(
        'شناسهٔ مدرسه معتبر نیست (حروف کوچک/عدد/خط تیره، ۲ تا ۶۳ نویسه).',
      );
    }
    return schoolHelperToken(s.secretKey, id);
  }

  /// ردیف ۲۰۹ — مدرسه‌هایی که توکنشان باطل شده است.
  Future<List<String>> revokedSchools() async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) return const [];
    final t = transport();
    try {
      return await readRevokedSchools(s, t);
    } finally {
      t.close();
    }
  }

  /// ردیف ۲۰۹ — ابطال توکن مدرسه: نشان مهرشده در صندوقچه نوشته می‌شود تا
  /// هر اجراکننده‌ای پیش از پذیرش کار مدرسه آن را ببیند و رد کند.
  Future<void> revokeSchoolToken(String schoolId) async {
    final s = _s3;
    if (s == null || s.bucket.isEmpty) {
      throw const S3Failure('اول دیتابیس را در همین صفحه تنظیم و ذخیره کنید.');
    }
    final id = schoolId.trim();
    if (!schoolIdRe.hasMatch(id)) {
      throw const S3Failure(
        'شناسهٔ مدرسه معتبر نیست (حروف کوچک/عدد/خط تیره، ۲ تا ۶۳ نویسه).',
      );
    }
    final t = transport();
    try {
      await writeSchoolTokenRevoked(s, t, id, _now());
    } finally {
      t.close();
    }
  }

  Future<String?> _read(String k) async {
    try {
      return await secure.read(k);
    } on Object {
      return null;
    }
  }

  Future<void> _write(String k, String v) async {
    try {
      await secure.write(k, v);
    } on Object {
      // بدون انبار امن: شناسه فقط در همین اجرا
    }
  }

  Future<void> dispose() async {
    router.dispose();
    policy.dispose();
    await _node?.dispose();
  }
}
