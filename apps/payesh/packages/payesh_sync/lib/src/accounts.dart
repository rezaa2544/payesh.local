// Row 128 / W7 — accounts: username + password of every user (web: `actUserCreds`,
// `user-auto-pw`, `user-pick-pw`, `user-password`, form `user-creds`, form `own-password`).
//
// Passwords are the one write of row 128 that is ONLINE BY DESIGN (documented in the parity
// matrix): the server keeps only a PBKDF2 verifier plus a sealed copy for the manager
// (server/auth.js `setPassword`, F‑01) and never accepts a password, hash or sealed copy from a
// device through sync (server/sync.js deletes `password_enc`/`password_plain`). Queuing a plain
// password on the device would put it on disk in the outbox — exactly what F‑01 forbids. So:
//   * the manager's credential actions call the school server directly and fail with a clear
//     "needs the school server" message when it is unreachable — nothing is half-written;
//   * the username part (= mobile number) is an ordinary users field: it goes through the
//     offline queue like every other edit (UserDirectory.edit, W6);
//   * the random-password generator is local.
import 'dart:math';

import 'lan_access.dart';
import 'records.dart';

/// Username/password of one user as the manager sees it (`GET /api/admin/users/credentials`).
final class AccountCredential {
  const AccountCredential({
    required this.id,
    required this.name,
    required this.role,
    required this.username,
    this.password,
    this.custom = '',
    this.phone = '',
  });
  final int id;
  final String name;
  final String role;

  /// What the user types to sign in: the manager's own user name (row 160) when set, else the
  /// mobile number (or national id when there is no mobile).
  final String username;

  /// Row 160 — user name the manager chose (Latin, or a 4–9 digit code); '' = the mobile number.
  final String custom;

  /// Mobile number on the server (also the number of the SMS login).
  final String phone;

  /// Current password when the server can show it (set by the manager, or still the national
  /// id); null = the user changed it — only a new one can be set.
  final String? password;
}

enum AccountError {
  /// The school server did not answer (or this device is not on the school's own server).
  offline,
  notManager,
  notFound,
  shortPassword,
  badPhone,
  duplicatePhone,

  /// Neither a mobile number nor a national id: no username possible.
  noLogin,

  /// Own password: the current password is wrong.
  wrongCurrent,

  /// Row 160 — the user name has a wrong shape.
  badUsername,

  /// Row 160 — the user name is someone else's user name / mobile / national id.
  duplicateUsername,

  /// Row 197 (F16) — own password: the new one is the first password (the national id).
  passwordIsDefault,

  /// Row 197 (F16) — own password: the new one is the current one.
  passwordUnchanged,

  /// Row 220 — the server refused because the subscription/school is not active.
  subscriptionRequired,
  unknown,
}

final class AccountFailure implements Exception {
  const AccountFailure(this.kind, [this.detail]);
  final AccountError kind;
  final String? detail;

  String get messageFa => switch (kind) {
    AccountError.offline => 'رمز فقط با اتصال به سرور مدرسه عوض می‌شود — اتصال را بررسی کنید و دوباره بزنید',
    AccountError.notManager => 'این کار فقط برای مدیر است',
    AccountError.notFound => 'این کاربر روی سرور پیدا نشد',
    AccountError.shortPassword => 'رمز باید حداقل ۴ نویسه باشد',
    AccountError.badPhone => 'شمارهٔ همراه باید ۱۱ رقم و با ۰۹ باشد',
    AccountError.duplicatePhone =>
      'این شماره قبلاً برای ${detail ?? 'کاربر دیگری'} ثبت شده',
    AccountError.noLogin =>
      'این کاربر نه شمارهٔ همراه دارد نه کد ملی — اول یکی را ثبت کنید',
    AccountError.wrongCurrent => 'رمز فعلی درست نیست',
    AccountError.badUsername => AccountRules.usernameRuleFa,
    AccountError.duplicateUsername =>
      'این نام کاربری قبلاً برای ${detail ?? 'کاربر دیگری'} ثبت شده',
    AccountError.passwordIsDefault =>
      'رمز تازه نباید کد ملی باشد — رمز دیگری انتخاب کنید',
    AccountError.passwordUnchanged =>
      'رمز تازه با رمز فعلی یکی است — رمز دیگری انتخاب کنید',
    AccountError.subscriptionRequired =>
      'اشتراک این حساب فعال نیست — از صفحهٔ اشتراک آن را فعال کنید',
    AccountError.unknown => 'انجام نشد — دوباره امتحان کنید',
  };

  @override
  String toString() =>
      'AccountFailure(${kind.name}${detail == null ? '' : ' $detail'})';
}

/// Local rules shared by the pages and the server calls (server/auth.js).
abstract final class AccountRules {
  static const int minPassword = 4;
  static const String _chars = 'abcdefghjkmnpqrstuvwxyz23456789';

  /// The web client's "رمز تصادفی": 8 characters without look-alikes (no i/l/o/0/1).
  static String randomPassword([Random? r]) {
    final rnd = r ?? Random.secure();
    return String.fromCharCodes(
      List.generate(8, (_) => _chars.codeUnitAt(rnd.nextInt(_chars.length))),
    );
  }

  /// username = mobile (≥ 10 digits), else a 10-digit national id (server/auth.js
  /// `credentialsFor`); '' = no way to sign in yet.
  static String usernameOf(Map<String, Object?> user) {
    final phone = SchoolRecords.digitsOnly('${user['phone'] ?? ''}');
    if (phone.length >= 10) return phone;
    final nid = SchoolRecords.digitsOnly('${user['national_id'] ?? ''}');
    return nid.length == 10 ? nid : '';
  }

  /// Row 160/166 — a user name: 3–32 of a-z 0-9 . _ - @ in any order, digits only too
  /// (server/auth.js `validUsername`).
  static const String usernameRuleFa = LanServerRules.usernameRuleFa;

  /// The user name as the server stores it (lower-case Latin, or Latin digits).
  static String normUsername(String typed) =>
      LanServerRules.normalizeLogin(typed);

  static String _latin(String s) {
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    const ar = '٠١٢٣٤٥٦٧٨٩';
    return String.fromCharCodes(
      s.runes.map((r) {
        final ch = String.fromCharCode(r);
        final i = fa.indexOf(ch);
        final j = ar.indexOf(ch);
        return i >= 0 ? 48 + i : (j >= 0 ? 48 + j : r);
      }),
    );
  }

  /// Why [typed] cannot be a user name, or null ('' = clear it: sign in with the mobile again).
  static String? usernameProblem(String typed) {
    final t = _latin(typed).trim();
    if (t.isEmpty) return null;
    if (RegExp('[A-Za-z]').hasMatch(t)) {
      return LanServerRules.usernameRe.hasMatch(t.toLowerCase())
          ? null
          : usernameRuleFa;
    }
    return LanServerRules.userCodeRe.hasMatch(t) ? null : usernameRuleFa;
  }

  static void checkPassword(String pw) {
    if (pw.length < minPassword) {
      throw const AccountFailure(AccountError.shortPassword);
    }
  }
}

/// What `POST /api/admin/pair-code` returns.
final class PairCard {
  const PairCard({
    required this.code,
    required this.display,
    required this.name,
    required this.role,
    this.refreshed = false,
  });
  final String code;
  final String display;
  final String name;
  final String role;
  final bool refreshed;

  factory PairCard.fromJson(Map<String, Object?> j) {
    final u = j['user'];
    final user = u is Map ? u : const <String, Object?>{};
    final code = '${j['code'] ?? ''}';
    return PairCard(
      code: code,
      display: '${j['display'] ?? code}',
      name: '${user['name'] ?? ''}',
      role: '${user['role'] ?? ''}',
      refreshed: j['refreshed'] == true,
    );
  }
}

/// The manager's credential actions and the user's own password change.
abstract interface class AccountsApi {
  Future<List<AccountCredential>> credentials();

  /// Sets the mobile, the manager's own user name (row 160; '' = back to the mobile) and/or a
  /// new password; returns the password to show, if any.
  Future<String?> setCredentials(
    int id, {
    String? phone,
    String? password,
    String? username,
  });

  /// "رمز = کد ملی" (server: national id, or 6 random digits without one); returns it.
  Future<String> autoPassword(int id);

  /// Row 172: the web «کارت پیوند» (`POST /api/admin/pair-code`). [refresh] revokes the old
  /// code and makes a new one.
  Future<PairCard> pairCode(int id, {bool refresh = false});

  /// The server's QR image of [text] (`GET /api/qr`), or null when there is none.
  Uri? qrImage(String text, {int scale = 6});

  /// The link the pair card's QR carries (web `location.origin + '/#/pair=' + code`).
  String pairLink(String code);

  Future<void> changeOwnPassword({
    required String current,
    required String next,
  });
}

/// [AccountsApi] on the school's own server (row 127 LAN mode).
final class LanAccounts implements AccountsApi {
  LanAccounts({
    required this.client,
    required this.server,
    required this.token,
  });

  final LanAccessClient client;
  final Uri server;

  /// A valid access token (refreshing when needed); null = signed out / offline.
  final Future<String?> Function() token;

  Future<Map<String, Object?>> _call(
    String method,
    String path, [
    Object? body,
  ]) async {
    String? t;
    try {
      t = await token();
    } on Object {
      t = null;
    }
    if (t == null) throw const AccountFailure(AccountError.offline);
    try {
      return await client.request(method, server.resolve(path), body, token: t);
    } on LanAccessFailure catch (e) {
      throw switch (e.wire) {
        'forbidden' => const AccountFailure(AccountError.notManager),
        'user_not_found' => const AccountFailure(AccountError.notFound),
        'bad_password' => const AccountFailure(AccountError.shortPassword),
        'bad_phone' => const AccountFailure(AccountError.badPhone),
        'duplicate_phone' => const AccountFailure(AccountError.duplicatePhone),
        'bad_username' => const AccountFailure(AccountError.badUsername),
        'duplicate_username' => const AccountFailure(
          AccountError.duplicateUsername,
        ),
        'no_phone' ||
        'no_national_id' => const AccountFailure(AccountError.noLogin),
        'bad_credentials' => const AccountFailure(AccountError.wrongCurrent),
        'password_is_default' => const AccountFailure(
          AccountError.passwordIsDefault,
        ),
        'password_unchanged' => const AccountFailure(
          AccountError.passwordUnchanged,
        ),
        'subscription_required' || 'school_inactive' || 'school_removed' =>
          const AccountFailure(AccountError.subscriptionRequired),
        _ when e.kind == LanAccessError.unreachable => const AccountFailure(
          AccountError.offline,
        ),
        _ => AccountFailure(AccountError.unknown, e.wire),
      };
    }
  }

  @override
  Future<List<AccountCredential>> credentials() async {
    final j = await _call('GET', '/api/admin/users/credentials');
    final rows = j['users'];
    if (rows is! List) return const [];
    return [
      for (final r in rows)
        if (r is Map && r['id'] is num)
          AccountCredential(
            id: (r['id'] as num).toInt(),
            name: '${r['name'] ?? ''}',
            role: '${r['role'] ?? ''}',
            username: '${r['username'] ?? ''}'.isNotEmpty
                ? '${r['username']}'
                : '${r['phone'] ?? ''}',
            custom: '${r['username'] ?? ''}',
            phone: '${r['phone'] ?? ''}',
            password: r['password'] is String ? r['password'] as String : null,
          ),
    ];
  }

  @override
  Future<String?> setCredentials(
    int id, {
    String? phone,
    String? password,
    String? username,
  }) async {
    final body = <String, Object?>{};
    if (username != null) {
      final problem = AccountRules.usernameProblem(username);
      if (problem != null) throw const AccountFailure(AccountError.badUsername);
      body['username'] = AccountRules.normUsername(username);
    }
    if (phone != null) {
      final p = SchoolRecords.digitsOnly(phone).isEmpty
          ? ''
          : SchoolRecords.mobile11(phone);
      if (p.isNotEmpty && !RegExp(r'^09\d{9}$').hasMatch(p)) {
        throw const AccountFailure(AccountError.badPhone);
      }
      body['phone'] = p;
    }
    if (password != null && password.isNotEmpty) {
      AccountRules.checkPassword(password);
      body['password'] = password;
    }
    if (body.isEmpty) return null;
    final j = await _call('PATCH', '/api/admin/users/$id', body);
    if (j['error'] == 'bad_password') {
      throw const AccountFailure(AccountError.shortPassword);
    }
    return j['password'] as String?;
  }

  @override
  Future<PairCard> pairCode(int id, {bool refresh = false}) async {
    final j = await _call('POST', '/api/admin/pair-code', {
      'user_id': id,
      'refresh': refresh,
    });
    if (j['ok'] == false || j['code'] == null) {
      throw AccountFailure(AccountError.unknown, '${j['error'] ?? ''}');
    }
    return PairCard.fromJson(j);
  }

  @override
  Uri? qrImage(String text, {int scale = 6}) => server.resolve(
    '/api/qr?text=${Uri.encodeQueryComponent(text)}&scale=$scale',
  );

  @override
  String pairLink(String code) =>
      '${server.origin}/#/pair=${Uri.encodeQueryComponent(code.replaceAll(RegExp('[^0-9A-Za-z]'), ''))}';

  @override
  Future<String> autoPassword(int id) async {
    final j = await _call('PATCH', '/api/admin/users/$id', {
      'auto_password': true,
    });
    final pw = j['password'];
    if (pw is! String || pw.isEmpty) {
      throw const AccountFailure(AccountError.noLogin);
    }
    return pw;
  }

  @override
  Future<void> changeOwnPassword({
    required String current,
    required String next,
  }) async {
    AccountRules.checkPassword(next);
    await _call('POST', '/api/auth/password', {
      'current': current,
      'next': next,
    });
  }
}
