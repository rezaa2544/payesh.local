import 'package:flutter/material.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_secure/payesh_secure.dart';
import 'package:payesh_ui/payesh_ui.dart';

import 'cloud_control.dart';
import 'local_platform.dart'
    show LocalPlatform, MonitorSettings, FleetFetcher, defaultFleetFetch;
import 's3_client.dart';

/// صفحهٔ «تنظیمات» داخل برنامه: دیتابیس (فضای ابری S3) و سرور پلتفرم.
class OwnerSettingsPage extends StatelessWidget {
  const OwnerSettingsPage({
    super.key,
    this.database,
    this.server,
    this.extra = const [],
  });

  /// ردیف ۱۶۴: «تعریف دیتابیس» و «تعریف سرور» به «زیرساخت» رفتند؛ اینجا فقط اگر داده شوند.
  final Widget? database;
  final Widget? server;

  /// بخش‌های دیگر (سرور کمکی، به‌روزرسانی برنامه).
  final List<Widget> extra;

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(PayeshTokens.space4),
    children: [
      Align(
        alignment: AlignmentDirectional.topStart,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ?database,
              for (final w in extra) ...[
                if (database != null || w != extra.first)
                  const SizedBox(height: PayeshTokens.space4),
                w,
              ],
              if (server != null) ...[
                const SizedBox(height: PayeshTokens.space4),
                server!,
              ],
            ],
          ),
        ),
      ),
    ],
  );
}

/* ── پایلوت: دیالوگ «کلید پیشین» برای بازیابی صریح پس از چرخش Secret ── */
class _PreviousSecretDialog extends StatefulWidget {
  const _PreviousSecretDialog();

  @override
  State<_PreviousSecretDialog> createState() => _PreviousSecretDialogState();
}

class _PreviousSecretDialogState extends State<_PreviousSecretDialog> {
  final _controller = TextEditingController();
  bool _obscure = true;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('بازیابی با کلید پیشین'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'اگر Secret دیتابیس را عمداً چرخانده‌اید، همان Secret پیشین که پاکت با آن مهر شده بود را وارد کنید. پاکت با آن باز می‌شود (گواهِ مالکیت دادهٔ پیشین) و سپس با Secret فعلی دوباره مهر و فرستاده می‌شود. اگر کلید اشتباه باشد، هیچ داده‌ای تغییر نمی‌کند.',
        ),
        const SizedBox(height: 12),
        FieldBox(
          width: kFieldText,
          child: TextField(
            key: const Key('recover-secret'),
            controller: _controller,
            obscureText: _obscure,
            autofocus: true,
            decoration: InputDecoration(
              labelText: 'Secret پیشین',
              suffixIcon: IconButton(
                tooltip: _obscure ? 'نمایش' : 'پنهان کردن',
                icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
          ),
        ),
      ],
    ),
    actions: [
      TextButton(
        key: const Key('recover-cancel'),
        onPressed: () => Navigator.pop(context),
        child: const Text('انصراف'),
      ),
      FilledButton(
        key: const Key('recover-confirm'),
        onPressed: () => Navigator.pop(context, _controller.text),
        child: const Text('بازیابی'),
      ),
    ],
  );
}

/// کارت یک بخش تنظیمات.
class SettingsSection extends StatelessWidget {
  const SettingsSection({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
  });
  final String title;
  final String subtitle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
    margin: EdgeInsets.zero,
    child: Padding(
      padding: const EdgeInsets.all(PayeshTokens.space4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(subtitle, style: TextStyle(color: context.tokens.muted)),
          const SizedBox(height: 12),
          ...children,
        ],
      ),
    ),
  );
}

Widget _msg(BuildContext context, String key, String? text, bool ok) =>
    text == null
    ? const SizedBox.shrink()
    : Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Text(
          text,
          key: Key(key),
          style: TextStyle(
            color: ok ? context.tokens.success : context.tokens.danger,
          ),
        ),
      );

Widget _input(
  String key,
  TextEditingController c,
  String label, {
  bool secret = false,
  bool digits = false,
  String? hint,
  Widget? suffix,
}) => Padding(
  padding: const EdgeInsets.only(bottom: 8),
  child: FieldBox(
    width: digits ? kFieldTiny : kFieldText,
    child: TextField(
      key: Key(key),
      controller: c,
      obscureText: secret,
      textDirection: TextDirection.ltr,
      autocorrect: false,
      enableSuggestions: false,
      keyboardType: digits ? TextInputType.number : TextInputType.text,
      maxLength: digits ? 6 : null,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        counterText: '',
        suffixIcon: suffix,
      ),
    ),
  ),
);

/// دیتابیس: آدرس، Access Key، Secret Key، آزمایش اتصال (ListBuckets با SigV4) و ذخیرهٔ امن.
class DatabaseSettingsPanel extends StatefulWidget {
  const DatabaseSettingsPanel({
    super.key,
    required this.secure,
    required this.transportFactory,
    this.now,
    this.onChanged,
    this.platform,
  });
  final SecureStore secure;
  final S3Transport Function() transportFactory;
  final DateTime Function()? now;

  /// پایلوت: در حالت محلی، پلتفرم برای «بازیابی صریح پس از چرخش Secret».
  /// در حالت سرور null می‌ماند و دکمهٔ بازیابی نمایش داده نمی‌شود.
  final LocalPlatform? platform;

  /// پس از ذخیره یا پاک کردن تنظیمات (سرور کمکی و سرور مستقل دوباره خوانده می‌شوند).
  final VoidCallback? onChanged;

  @override
  State<DatabaseSettingsPanel> createState() => _DatabaseSettingsPanelState();
}

class _DatabaseSettingsPanelState extends State<DatabaseSettingsPanel> {
  final _endpoint = TextEditingController();
  final _bucket = TextEditingController();
  final _access = TextEditingController();
  final _secret = TextEditingController();
  bool _loading = true;
  bool _busy = false;
  bool _showSecret = false;
  bool _connected = false;
  String? _message;
  bool _messageOk = false;
  List<String> _buckets = const [];
  List<Follower>? _followers;
  int? _publishedRev;
  String? _followersError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    S3Settings? s;
    String? err;
    int? rev;
    try {
      s = await S3Settings.load(widget.secure);
      rev = await loadPublishedRev(widget.secure);
    } on SecureStoreException {
      err = 'تنظیمات ذخیره‌شدهٔ دیتابیس خوانده نشد. لطفاً دوباره وارد کنید.';
    } on FormatException {
      err = 'تنظیمات ذخیره‌شدهٔ دیتابیس خراب است. لطفاً دوباره وارد کنید.';
    }
    if (!mounted) return;
    setState(() {
      _loading = false;
      _message = err;
      _publishedRev = rev;
      if (s != null) {
        _endpoint.text = endpointText(s.endpoint);
        _bucket.text = s.bucket;
        _access.text = s.accessKey;
        _secret.text = s.secretKey;
        _message = 'تنظیمات ذخیره‌شده بارگذاری شد.';
        _messageOk = true;
      }
    });
  }

  @override
  void dispose() {
    for (final c in [_endpoint, _bucket, _access, _secret]) {
      c.dispose();
    }
    super.dispose();
  }

  S3Settings? _form() {
    // آدرس خود صندوقچه چسبانده شده؟ (https://payesh-bucket.s3.us-east-005.backblazeb2.com)
    final split = splitBucketHost(_endpoint.text);
    if (split != null) {
      _endpoint.text = split.$1;
      if (_bucket.text.trim().isEmpty) _bucket.text = split.$2;
    }
    final err = validateS3Form(
      endpoint: _endpoint.text,
      accessKey: _access.text,
      secretKey: _secret.text,
      bucket: _bucket.text,
    );
    if (err != null) {
      setState(() {
        _message = err;
        _messageOk = false;
      });
      return null;
    }
    return S3Settings(
      endpoint: normalizeS3Endpoint(_endpoint.text)!,
      accessKey: _access.text.trim(),
      secretKey: _secret.text.trim(),
      bucket: _bucket.text.trim(),
    );
  }

  Future<void> _run({required bool save}) async {
    if (_busy) return;
    final s = _form();
    if (s == null) return;
    setState(() {
      _busy = true;
      _message = 'در حال اتصال به ${endpointText(s.endpoint)} …';
      _messageOk = true;
    });
    final t = widget.transportFactory();
    String msg;
    var ok = false;
    S3TestResult? r;
    try {
      r = await testS3Connection(s, t, now: widget.now);
      ok = r.ok;
      if (!r.ok) {
        msg = r.error!;
      } else if (!save) {
        msg = 'اتصال برقرار است.';
      } else {
        (msg, ok) = await _saveAndPublish(s, r.buckets, t);
      }
    } finally {
      t.close();
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _connected = r?.ok ?? false;
      _buckets = r?.buckets ?? const [];
      _message = msg;
      _messageOk = ok;
    });
  }

  /// پایلوت: بازیابی صریح پس از چرخش Secret. پاکت صندوقچه با «کلید پیشین»
  /// باز می‌شود (همین بازشدن گواهِ مالکیتِ دادهٔ پیشین است) و با Secret فعلی
  /// دوباره مهر و فرستاده می‌شود. باز نشد ⇒ هیچ چیز تغییر نمی‌کند و پیام
  /// دقیق می‌آید — نه حدس، نه بازنویسیِ کور.
  Future<void> _recover() async {
    if (_busy || widget.platform == null) return;
    final prev = await showDialog<String>(
      context: context,
      builder: (ctx) => const _PreviousSecretDialog(),
    );
    if (prev == null || !mounted) return;
    final secret = prev.trim();
    if (secret.isEmpty) return;
    setState(() {
      _busy = true;
      _message = 'در حال بازیابی با کلید پیشین …';
      _messageOk = true;
    });
    bool ok;
    try {
      ok = await widget.platform!.recoverRemoteState(secret);
    } on Object catch (e) {
      ok = false;
      if (mounted) {
        setState(() {
          _busy = false;
          _message = 'بازیابی انجام نشد: $e';
          _messageOk = false;
        });
      }
      return;
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _message = ok
          ? 'بازیابی انجام شد: پاکت با کلید پیشین باز شد و با Secret فعلی دوباره مهر شد.'
          : 'بازیابی انجام نشد: پاکت با این کلید پیشین باز نشد یا ارسال دوباره ممکن نشد؛ هیچ داده‌ای تغییر نکرد. اگر کلید را عمداً چرخانده‌اید، همان کلیدِ پیشِ حینِ چرخش را وارد کنید؛ در غیر این صورت Secret را در همین صفحه اصلاح کنید.';
      _messageOk = ok;
    });
  }

  /// ذخیرهٔ امن + اعلام به سرورهای مدرسه (`control/cloud-<kid>.json` در صندوقچه).
  Future<(String, bool)> _saveAndPublish(
    S3Settings form,
    List<String> buckets,
    S3Transport t,
  ) async {
    final bucket = form.bucket.isNotEmpty ? form.bucket : pickBucket(buckets);
    final s = form.withBucket(bucket ?? '');
    S3Settings? previous;
    try {
      previous = await S3Settings.load(widget.secure);
    } on Object {
      previous = null; // تنظیم قبلی خوانا نیست؛ فقط مقصد تازه اعلام می‌شود
    }
    try {
      await s.save(widget.secure);
      widget.onChanged?.call();
    } on SecureStoreException {
      return ('اتصال برقرار شد، ولی ذخیرهٔ امن تنظیمات ممکن نشد.', false);
    }
    if (mounted) setState(() => _bucket.text = s.bucket);
    if (bucket == null) {
      return (
        'اتصال برقرار شد و تنظیمات ذخیره شد. هنوز صندوقچه‌ای (Bucket) در این حساب نیست؛ '
            'یکی در پنل آروان بسازید و دوباره «آزمایش اتصال و ذخیره» را بزنید تا سرورهای مدرسه هم به آن وصل شوند.',
        false,
      );
    }
    if (previous != null && previous.bucket.isEmpty) {
      previous = previous.sameTarget(s.withBucket(''))
          ? previous.withBucket(bucket)
          : null; // صندوقچهٔ قبلی نامعلوم: فقط مقصد تازه
    }
    final rev = (widget.now ?? DateTime.now)().millisecondsSinceEpoch;
    try {
      final (res, warning) = await publishControl(
        target: s,
        previous: previous,
        transport: t,
        rev: rev,
        now: widget.now,
      );
      try {
        await widget.secure.write(ControlKeys.rev, '${res.rev}');
      } on SecureStoreException {
        // فقط برای نمایش «به‌روز/قدیمی» است
      }
      if (mounted) setState(() => _publishedRev = res.rev);
      final base =
          'اتصال برقرار شد و تنظیمات دیتابیس ذخیره شد (صندوقچه: ${s.bucket}). '
          'به سرورهای مدرسه هم اعلام شد؛ هر سرور حداکثر تا یک دقیقهٔ دیگر خودکار به همین دیتابیس وصل می‌شود.';
      return (warning == null ? base : '$base\n$warning', warning == null);
    } on S3Failure catch (e) {
      return (
        'اتصال برقرار شد و تنظیمات ذخیره شد، ولی اعلام به سرورهای مدرسه ممکن نشد: ${e.messageFa}',
        false,
      );
    }
  }

  Future<void> _loadFollowers() async {
    if (_busy) return;
    final s = _form();
    if (s == null) return;
    final bucket = s.bucket;
    if (bucket.isEmpty) {
      setState(() {
        _followers = null;
        _followersError =
            'اول «آزمایش اتصال و ذخیره» را بزنید تا صندوقچه معلوم شود.';
      });
      return;
    }
    setState(() {
      _busy = true;
      _followersError = null;
    });
    final t = widget.transportFactory();
    List<Follower>? list;
    String? err;
    try {
      list = await readFollowers(s, t, now: widget.now);
    } on S3Failure catch (e) {
      err = e.messageFa;
    } finally {
      t.close();
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _followers = list;
      _followersError = err;
    });
  }

  String _followerLine(Follower f) {
    final state = !f.ok
        ? 'خطا: ${f.error ?? 'نامعلوم'}'
        : (_publishedRev == null || f.rev >= _publishedRev!)
        ? 'پیرو و به‌روز ✅'
        : 'هنوز روی تنظیم قبلی';
    final at = f.at.length >= 16
        ? f.at.substring(0, 16).replaceFirst('T', ' ')
        : f.at;
    return '${f.host} · $state · آخرین گزارش: $at (UTC)';
  }

  Future<void> _clear() async {
    try {
      await S3Settings.clear(widget.secure);
      widget.onChanged?.call();
    } on SecureStoreException {
      return; // حذف ناموفق: فرم دست نمی‌خورد
    }
    if (!mounted) return;
    setState(() {
      _endpoint.clear();
      _bucket.clear();
      _access.clear();
      _secret.clear();
      _connected = false;
      _buckets = const [];
      _message = 'تنظیمات دیتابیس از این دستگاه پاک شد.';
      _messageOk = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: EdgeInsets.all(PayeshTokens.space4),
          child: LinearProgressIndicator(),
        ),
      );
    }
    return SettingsSection(
      key: const Key('db-panel'),
      title: 'تعریف دیتابیس',
      subtitle: 'یک دیتابیس برای کل سامانه؛ دادهٔ هر مدرسه در بخش جدای خودش، بدون تداخل با مدارس دیگر. نشانی (لینک) دیتابیس، نام صندوقچه، کلید دسترسی (Access Key) و کلید مخفی (Secret Key) را وارد کنید. کلیدها روی همین دستگاه رمزنگاری‌شده می‌مانند و به برنامهٔ کاربران داده نمی‌شوند؛ سرورهای پایش با پیام رمزنگاری‌شده‌ای که در خود دیتابیس گذاشته می‌شود خودکار به همین دیتابیس وصل می‌شوند و هر تغییر را دنبال می‌کنند.',
      children: [
        _msg(context, 'db-msg', _message, _messageOk),
        _input(
          'db-endpoint',
          _endpoint,
          'آدرس دیتابیس',
          hint: 's3.us-east-005.backblazeb2.com',
        ),
        _input(
          'db-bucket',
          _bucket,
          'نام صندوقچه (Bucket)',
          hint: 'payesh-bucket — خالی = خودکار',
        ),
        _input('db-access', _access, 'Access Key'),
        _input(
          'db-secret',
          _secret,
          'Secret Key',
          secret: !_showSecret,
          suffix: IconButton(
            key: const Key('db-secret-toggle'),
            tooltip: _showSecret ? 'پنهان کردن' : 'نمایش',
            icon: Icon(
              _showSecret
                  ? Icons.visibility_off_outlined
                  : Icons.visibility_outlined,
            ),
            onPressed: () => setState(() => _showSecret = !_showSecret),
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton(
              key: const Key('db-save'),
              onPressed: _busy ? null : () => _run(save: true),
              child: const Text('آزمایش اتصال و ذخیره'),
            ),
            OutlinedButton(
              key: const Key('db-test'),
              onPressed: _busy ? null : () => _run(save: false),
              child: const Text('فقط آزمایش اتصال'),
            ),
            OutlinedButton(
              key: const Key('db-followers'),
              onPressed: _busy ? null : _loadFollowers,
              child: const Text('وضعیت سرورهای پایش'),
            ),
            if (widget.platform != null)
              TextButton(
                key: const Key('db-recover'),
                onPressed: _busy ? null : _recover,
                child: const Text('بازیابی با کلید پیشین'),
              ),
            TextButton(
              key: const Key('db-clear'),
              onPressed: _busy ? null : _clear,
              child: const Text('پاک کردن تنظیمات'),
            ),
          ],
        ),
        if (_busy)
          const Padding(
            padding: EdgeInsets.only(top: 12),
            child: LinearProgressIndicator(),
          ),
        if (_connected) ...[
          const SizedBox(height: 16),
          Text(
            _buckets.isEmpty
                ? 'هنوز صندوقچه‌ای (Bucket) در این حساب نیست.'
                : 'صندوقچه‌ها (${_buckets.length}):',
            key: const Key('db-buckets-title'),
          ),
          for (final b in _buckets)
            ListTile(
              dense: true,
              leading: const Icon(Icons.inventory_2_outlined),
              title: Text(b, textDirection: TextDirection.ltr),
            ),
        ],
        if (_followersError != null) ...[
          const SizedBox(height: 12),
          _msg(context, 'db-followers-error', _followersError, false),
        ],
        if (_followers != null) ...[
          const SizedBox(height: 16),
          Text(
            _followers!.isEmpty
                ? 'هنوز هیچ سرور مدرسه‌ای به این صندوقچه گزارش نداده است. سرور مدرسه باید یک بار با همین کلیدها تنظیم شده باشد؛ از آن به بعد خودش تغییرات را دنبال می‌کند.'
                : 'سرورهای مدرسه (${_followers!.length}):',
            key: const Key('db-followers-title'),
          ),
          for (final (i, f) in _followers!.indexed)
            ListTile(
              key: Key('db-follower-$i'),
              dense: true,
              leading: Icon(
                f.ok ? Icons.dns_outlined : Icons.error_outline,
                color: f.ok ? context.tokens.success : context.tokens.danger,
              ),
              title: Text(_followerLine(f)),
            ),
        ],
      ],
    );
  }
}

/// سرور پلتفرم (اختیاری): نشانی + ورود به حساب سرور. بدون آن بخش‌ها از سرور مستقل همین دستگاه خوانده می‌شوند.
class ServerSettingsPanel extends StatefulWidget {
  const ServerSettingsPanel({
    super.key,
    required this.origin,
    required this.session,
    required this.onSaveOrigin,
    required this.onLogin,
    required this.onDisconnect,
  });
  final Uri? origin;
  final OwnerSession? session;
  final Future<void> Function(Uri origin) onSaveOrigin;
  final Future<String?> Function(String id, String password, String totp)
  onLogin;
  final VoidCallback onDisconnect;

  @override
  State<ServerSettingsPanel> createState() => _ServerSettingsPanelState();
}

class _ServerSettingsPanelState extends State<ServerSettingsPanel> {
  late final _origin = TextEditingController(
    text: widget.origin == null ? '' : originText(widget.origin!),
  );
  final _id = TextEditingController();
  final _pw = TextEditingController();
  final _totp = TextEditingController();
  String? _message;
  bool _ok = false;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_origin, _id, _pw, _totp]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _saveOrigin() async {
    final o = normalizeOrigin(_origin.text);
    if (o == null) {
      setState(() {
        _message = 'نشانی معتبر نیست: فقط https://نام‌سرور[:درگاه] (یا http://127.0.0.1 برای آزمایش محلی)، بدون مسیر.';
        _ok = false;
      });
      return;
    }
    await widget.onSaveOrigin(o);
    if (!mounted) return;
    setState(() {
      _message = 'نشانی سرور ذخیره شد. حالا با حساب سرور وارد شوید.';
      _ok = true;
    });
  }

  Future<void> _login() async {
    if (_busy) return;
    final id = _id.text, pw = _pw.text, code = _totp.text;
    _pw.clear();
    _totp.clear();
    setState(() => _busy = true);
    final err = await widget.onLogin(id, pw, code);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _message = err ?? 'به سرور پلتفرم وصل شدید.';
      _ok = err == null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.session;
    return SettingsSection(
      title: 'سرور پلتفرم (اختیاری)',
      subtitle: 'لازم نیست: بدون آن همهٔ بخش‌ها روی همین دستگاه (سرور مستقل) کار می‌کنند و داده‌ها در دیتابیس بالا هم نگه داشته می‌شوند. فقط اگر سرور پلتفرم جداگانه دارید و وارد آن شوید، بخش‌ها از آن خوانده می‌شوند.',
      children: [
        _msg(context, 'srv-msg', _message, _ok),
        _input(
          'srv-origin',
          _origin,
          'نشانی سرور',
          hint: 'https://owner.example.ir',
        ),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: OutlinedButton(
            key: const Key('srv-origin-save'),
            onPressed: _saveOrigin,
            child: const Text('ذخیرهٔ نشانی'),
          ),
        ),
        if (widget.origin != null && s == null) ...[
          const SizedBox(height: 16),
          _input('srv-id', _id, 'شناسهٔ ورود سرور'),
          _input('srv-pw', _pw, 'رمز عبور سرور', secret: true),
          _input('srv-totp', _totp, 'کد دومرحله‌ای سرور', digits: true),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: FilledButton(
              key: const Key('srv-login'),
              onPressed: _busy ? null : _login,
              child: const Text('ورود به سرور'),
            ),
          ),
        ],
        if (s != null) ...[
          const SizedBox(height: 16),
          Text(
            'وصل است — نقش: ${s.role.label}',
            key: const Key('srv-status'),
            style: TextStyle(color: context.tokens.success),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              key: const Key('srv-disconnect'),
              onPressed: widget.onDisconnect,
              child: const Text('قطع اتصال از سرور'),
            ),
          ),
        ],
      ],
    );
  }
}

/// «پایش ناوگان» — نشانی سرویس پایش (Worker کلادفلر روی دامنهٔ اختصاصی) و توکن
/// مالک. توکن هرگز در بسته پخته نیست (D‑23): مالک یک بار اینجا وارد می‌کند و فقط
/// در انبار امن دستگاه (DPAPI/Keystore) ذخیره می‌شود — همان الگوی کلید دیتابیس.
/// بدون آن، صفحهٔ سلامت راهنما نشان می‌دهد و با آن، وضعیت زندهٔ همهٔ مدارس.
class MonitorSettingsPanel extends StatefulWidget {
  const MonitorSettingsPanel({
    super.key,
    required this.secure,
    this.fetch,
    this.onChanged,
  });

  final SecureStore secure;

  /// برای آزمون: HTTP واقعی را با یک fetch ساختگی جایگزین می‌کند.
  final FleetFetcher? fetch;

  /// پس از ذخیره/پاک کردن تا صفحهٔ سلامت دوباره خوانده شود.
  final VoidCallback? onChanged;

  @override
  State<MonitorSettingsPanel> createState() => _MonitorSettingsPanelState();
}

class _MonitorSettingsPanelState extends State<MonitorSettingsPanel> {
  final _url = TextEditingController(text: MonitorSettings.defaultUrl);
  final _token = TextEditingController();
  bool _loading = true;
  bool _busy = false;
  bool _showToken = false;
  bool _saved = false;
  String? _message;
  bool _messageOk = false;

  FleetFetcher get _fetch => widget.fetch ?? defaultFleetFetch;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final s = await MonitorSettings.load(widget.secure);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (s != null) {
        _url.text = '${s.url}';
        _token.text = s.token;
        _saved = true;
        _message = 'تنظیمات ذخیره‌شدهٔ پایش بارگذاری شد.';
        _messageOk = true;
      }
    });
  }

  @override
  void dispose() {
    _url.dispose();
    _token.dispose();
    super.dispose();
  }

  /// نشانی معتبر (https، مطلق) + توکن غیرخالی؛ یا null با پیام خطا.
  MonitorSettings? _form() {
    final rawUrl = _url.text.trim();
    final u = Uri.tryParse(
      rawUrl.isEmpty ? MonitorSettings.defaultUrl : rawUrl,
    );
    final tok = _token.text.trim();
    if (u == null || !u.isAbsolute || u.scheme != 'https') {
      setState(() {
        _message = 'نشانی باید https و کامل باشد (مثل https://monitor.payeshschool.ir).';
        _messageOk = false;
      });
      return null;
    }
    if (tok.isEmpty) {
      setState(() {
        _message = 'توکن مالک سرویس پایش را وارد کنید.';
        _messageOk = false;
      });
      return null;
    }
    return MonitorSettings(url: u, token: tok);
  }

  Future<void> _test() async {
    if (_busy) return;
    final s = _form();
    if (s == null) return;
    setState(() {
      _busy = true;
      _message = 'در حال آزمایش اتصال به ${s.url.host} …';
      _messageOk = true;
    });
    final r = await _fetch(s.url.replace(path: '/api/fleet/report'), {
      'x-payesh-owner': s.token,
    });
    final ok = r.status == 200 && r.body != null && r.body!['ok'] == true;
    if (!mounted) return;
    setState(() {
      _busy = false;
      _messageOk = ok;
      _message = ok
          ? 'اتصال برقرار است — دادهٔ زندهٔ ناوگان خوانده شد.'
          : (r.status == 0
                ? 'سرویس پایش در دسترس نیست (شبکه/DNS). دوباره تلاش کنید.'
                : 'سرویس پاسخ داد ولی توکن پذیرفته نشد (HTTP ${r.status}). توکن مالک را بررسی کنید.');
    });
  }

  Future<void> _save() async {
    if (_busy) return;
    final s = _form();
    if (s == null) return;
    setState(() {
      _busy = true;
      _message = 'در حال ذخیرهٔ امن تنظیمات …';
      _messageOk = true;
    });
    try {
      await s.save(widget.secure);
      widget.onChanged?.call();
      if (!mounted) return;
      setState(() {
        _busy = false;
        _saved = true;
        _messageOk = true;
        _message = 'ذخیره شد. صفحهٔ «سلامت» از این پس وضعیت زندهٔ ناوگان را از سرویس پایش می‌خواند.';
      });
    } on SecureStoreException {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _messageOk = false;
        _message = 'ذخیرهٔ امن تنظیمات ممکن نشد.';
      });
    }
  }

  Future<void> _clear() async {
    if (_busy) return;
    await MonitorSettings.clear(widget.secure);
    widget.onChanged?.call();
    if (!mounted) return;
    setState(() {
      _saved = false;
      _messageOk = true;
      _message = 'تنظیمات پایش پاک شد؛ صفحهٔ سلامت دوباره راهنما نشان می‌دهد.';
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const SettingsSection(
        title: 'پایش ناوگان',
        subtitle: 'در حال بارگذاری …',
        children: [SizedBox.shrink()],
      );
    }
    return SettingsSection(
      title: 'پایش ناوگان',
      subtitle:
          'نشانی سرویس پایش (کلادفلر) و توکن مالک. توکن فقط روی همین دستگاه و رمزشده '
          'نگه داشته می‌شود و هرگز در بستهٔ برنامه نیست.',
      children: [
        _msg(context, 'monitor-msg', _message, _messageOk),
        _input(
          'monitor-url',
          _url,
          'نشانی سرویس پایش',
          hint: MonitorSettings.defaultUrl,
        ),
        _input(
          'monitor-token',
          _token,
          'توکن مالک',
          secret: !_showToken,
          suffix: IconButton(
            key: const Key('monitor-show'),
            tooltip: _showToken ? 'پنهان کن' : 'نشان بده',
            icon: Icon(_showToken ? Icons.visibility_off : Icons.visibility),
            onPressed: () => setState(() => _showToken = !_showToken),
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton(
              key: const Key('monitor-save'),
              onPressed: _busy ? null : _save,
              child: const Text('ذخیرهٔ امن'),
            ),
            OutlinedButton(
              key: const Key('monitor-test'),
              onPressed: _busy ? null : _test,
              child: const Text('آزمایش اتصال'),
            ),
            if (_saved)
              TextButton(
                key: const Key('monitor-clear'),
                onPressed: _busy ? null : _clear,
                child: const Text('پاک کردن'),
              ),
          ],
        ),
      ],
    );
  }
}
