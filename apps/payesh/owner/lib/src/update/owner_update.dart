// به‌روزرسانی درجای پنل مالک — هستهٔ مشترک در payesh_update (ردیف ۱۴۸؛ همان کد برنامهٔ
// مدرسه). اینجا فقط مشخصات انتشار پنل مالک است:
//   • مانیفست: owner-continuous/owner-update.json (فقط از GitHub، TLS)؛
//   • فایل‌ها: owner-files/<sha>.gz — اول از آینهٔ صندوقچهٔ آروان (payesh/updates/owner/)؛
//   • اندروید: owner-continuous/payesh-owner.apk (درون برنامه دانلود و نصب می‌شود).

import 'package:payesh_core/io.dart' show isWeb32;
import 'package:payesh_update/core.dart';

// فقط هستهٔ Dart خالص: tool/update_e2e.dart با `dart run` (بدون Flutter) همین را وارد می‌کند.
export 'package:payesh_update/core.dart';

const String ownerUpdateSchema = 'payesh-owner-update/1';
const String ownerRepo = 'rezaa2544/payesh.local';
const String mirrorPrefix = 'payesh/updates/owner/';
const String ownerExe = 'payesh_owner.exe';

/// شمارهٔ ساخت همین برنامه (CI: `--dart-define=PAYESH_OWNER_BUILD=<run_number>`).
const int ownerBuild = int.fromEnvironment('PAYESH_OWNER_BUILD');

/// نسخهٔ یکپارچهٔ همهٔ نصب‌کننده‌ها (همان `version:` در pubspec.yaml و ریشه‌ی package.json).
/// از ردیف ۱۹۲ («همه چیز یک نسخه»): یک نسخه برای همهٔ پنل‌ها و نصب‌کننده‌ها؛ به‌روزرسانی با شمارهٔ
/// ساخت CI سنجیده می‌شود (نمایشی ثابت: `1.3.0`).
const String ownerVersionBase = '1.3.10';

const UpdateChannel ownerChannel = UpdateChannel(
  id: 'owner',
  schema: ownerUpdateSchema,
  // ردیف ۱۶۹ (D-50): نسخهٔ ۳۲بیتی ویندوز کانال خودش را دارد (پوستهٔ CEF + ساخت وب).
  manifest: isWeb32
      ? 'https://github.com/$ownerRepo/releases/download/win32-continuous/owner32-update.json'
      : 'https://github.com/$ownerRepo/releases/download/owner-continuous/owner-update.json',
  blobs: isWeb32
      ? 'https://github.com/$ownerRepo/releases/download/owner32-files/'
      : 'https://github.com/$ownerRepo/releases/download/owner-files/',
  apk:
      'https://github.com/$ownerRepo/releases/download/owner-continuous/payesh-owner.apk',
  exeName: ownerExe,
  stagingFolder: isWeb32 ? 'PayeshOwner32' : 'PayeshOwner',
  versionBase: ownerVersionBase,
  build: ownerBuild,
);

final Uri defaultManifestUrl = ownerChannel.manifestUrl;
final Uri defaultBlobBase = ownerChannel.blobBase;

/// اندروید: بستهٔ کامل آخرین نسخه (همان انتشار owner-continuous).
final Uri defaultApkUrl = ownerChannel.apkUrl;

/// نسخهٔ نمایشی یک ساخت: `1.3.0` (نسخهٔ یکپارچهٔ انتشار).
String versionOf(int build) => ownerChannel.versionOf(build);

/// نسخهٔ همین برنامه (نوار بالا).
final String ownerVersion = ownerChannel.version;

typedef OwnerUpdateManifest = UpdateManifest;
