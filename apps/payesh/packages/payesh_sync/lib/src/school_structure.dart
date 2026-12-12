// ردیف ۱۹۵ — ساختار آموزشی مدرسه بر پایهٔ مقطع (p2 `26-curriculum.js` و `18-modals.js`):
//   * ابتدایی (اول تا ششم) و متوسطه اول (هفتم تا نهم) = «کلاس‌محور»: کلاس‌ها ثابت‌اند، هر کلاس اتاق
//     و دبیر پایه دارد، رشته ندارد و برنامهٔ هفتگی برای هر کلاس جدا چیده می‌شود؛
//   * متوسطه دوم (دهم تا دوازدهم، شاخهٔ نظری / فنی و حرفه‌ای / کاردانش) = «رشته‌محور»: محور اصلی
//     «پایه × رشته» است، رشته فقط از شاخه‌های اعلام‌شدهٔ مدرسه، و مدیر کلاس/کارگاهِ هر زنگ را در
//     برنامهٔ هفتگی تعیین می‌کند.
// مقطع از مشخصات مدرسه (schools/1 `level`) خوانده می‌شود؛ اگر هنوز پر نشده باشد، از داده حدس زده
// می‌شود (کلاسِ رشته‌محور یا پایهٔ دهم به بالا ⇒ رشته‌محور).
import 'records.dart';
import 'classes.dart' show gradeLevel, normName;

/// p2 `LEVELS`.
const List<String> schoolLevelsFa = [
  'پیش‌دبستانی',
  'ابتدایی',
  'متوسطه اول',
  'متوسطه دوم',
];

/// p2 `GRADES_OF_LEVEL` + ردیف ۲۲۷: پیش‌دبستانی دو پایه دارد (اول/دوم) و همیشه
/// کلاس‌محور و توصیفی است، بدون نمرهٔ کمّی/امتحان/برنامهٔ امتحانات.
const Map<String, List<String>> levelGrades = {
  'پیش‌دبستانی': ['پیش‌دبستانی اول', 'پیش‌دبستانی دوم'],
  'ابتدایی': ['اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم'],
  'متوسطه اول': ['هفتم', 'هشتم', 'نهم'],
  'متوسطه دوم': ['دهم', 'یازدهم', 'دوازدهم'],
};

/// p2 `BRANCHES` (شاخه‌ها و رشته‌های متوسطه دوم) — همان `schoolBranches` در payesh_ui.
const Map<String, List<String>> levelBranches = {
  'نظری': [
    'ریاضی فیزیک',
    'علوم تجربی',
    'ادبیات و علوم انسانی',
    'علوم و معارف اسلامی',
  ],
  'فنی و حرفه‌ای': [
    'الکتروتکنیک',
    'الکترونیک',
    'مکانیک خودرو',
    'کامپیوتر',
    'حسابداری',
    'ساختمان',
    'گرافیک',
  ],
  'کاردانش': ['تعمیر لوازم خانگی', 'طراحی دوخت', 'تأسیسات', 'صنایع غذایی'],
};

/// مقطعِ یک متن («متوسطهٔ دوم»، «متوسطه دوم»، «دبستان»…) یا '' اگر شناخته نشده باشد.
/// ردیف ۲۲۷: نگارش‌های «پیش‌دبستانی/پیش دبستانی/پیش‌دونستی/پیش‌دبستان» همه همین مقطع‌اند.
String levelOf(Object? text) {
  final t = normName(text).replaceAll('ٔ', '');
  if (t.isEmpty) return '';
  if (t.contains('پیش') && (t.contains('دبست') || t.contains('دونست'))) {
    return 'پیش‌دبستانی';
  }
  if (t.contains('دوم') && t.contains('متوسطه')) return 'متوسطه دوم';
  if (t.contains('اول') && t.contains('متوسطه')) return 'متوسطه اول';
  if (t.contains('ابتدا') || t.contains('دبستان')) return 'ابتدایی';
  return '';
}

/// مقطعِ یک پایه: ۱–۶ ابتدایی، ۷–۹ متوسطه اول، ۱۰–۱۲ متوسطه دوم؛
/// ردیف ۲۲۷: پایه‌های پیش‌دبستانی با کد −۱/−۲ (تا با «اول» اشتباه نشوند) یا ''.
String levelOfGrade(Object? grade) {
  final n = gradeLevel(grade);
  if (n == -1 || n == -2) return 'پیش‌دبستانی';
  if (n == 0) return '';
  return n <= 6 ? 'ابتدایی' : (n <= 9 ? 'متوسطه اول' : 'متوسطه دوم');
}

final class SchoolStructure {
  const SchoolStructure({
    required this.level,
    required this.fieldBased,
    this.branches = const [],
    this.fields = const [],
  });

  /// مقطع اعلام‌شدهٔ مدرسه یا '' (هنوز تعیین نشده).
  final String level;

  /// true = رشته‌محور (متوسطه دوم)، false = کلاس‌محور (ابتدایی / متوسطه اول).
  final bool fieldBased;

  /// شاخه‌ها و رشته‌های اعلام‌شده در مشخصات مدرسه (فقط متوسطه دوم).
  final List<String> branches;
  final List<String> fields;

  bool get classBased => !fieldBased;

  /// برچسب فارسی برای نوار راهنما.
  String get modeFa => fieldBased ? 'رشته‌محور' : 'کلاس‌محور';

  /// پایه‌های مقطع (خالی اگر مقطع تعیین نشده).
  List<String> get grades => levelGrades[level] ?? const [];

  /// رشته‌های مجاز: رشته‌های تیک‌خورده، وگرنه همهٔ رشته‌های شاخه‌های اعلام‌شده.
  List<String> get allowedFields {
    if (fields.isNotEmpty) return fields;
    return [for (final b in branches) ...?levelBranches[b]];
  }

  /// آیا [grade] در مقطع مدرسه هست؟ (مقطعِ نامعلوم = همه مجاز)
  bool gradeFits(String grade) {
    if (level.isEmpty) return true;
    return levelOfGrade(grade) == level;
  }

  /// آیا [field] جزو رشته‌های اعلام‌شدهٔ مدرسه است؟ (بدون اعلام = همه مجاز)
  bool fieldFits(String field) {
    final allowed = allowedFields;
    if (allowed.isEmpty) return true;
    final k = normName(field);
    return allowed.any((x) => normName(x) == k);
  }

  static Future<SchoolStructure> read(SchoolRecords db) async {
    final s = (await db.get('schools', 1))?.data ?? const {};
    if (levelOf(s['level']).isNotEmpty ||
        (s['branches'] is List && (s['branches'] as List).isNotEmpty)) {
      return from(s, const []);
    }
    return from(s, [for (final c in await db.allOrEmpty('classes')) c.data]);
  }

  /// Row 204: the same answer from the school row and the class rows already read (the
  /// attendance and grade books read their own engine, not [SchoolRecords]).
  static SchoolStructure from(
    Map<String, Object?> s,
    Iterable<Map<String, Object?>> classes,
  ) {
    final level = levelOf(s['level']);
    List<String> list(Object? v) => [
      if (v is List)
        for (final x in v)
          if (SchoolRecords.str(x).isNotEmpty) SchoolRecords.str(x),
    ];
    final branches = list(s['branches']);
    final fields = list(s['fields']);
    if (level.isNotEmpty) {
      return SchoolStructure(
        level: level,
        fieldBased: level == 'متوسطه دوم',
        branches: branches,
        fields: fields,
      );
    }
    // مقطع هنوز تعیین نشده: از داده حدس می‌زنیم (رفتار پیش از ردیف ۱۹۵ حفظ می‌شود)
    var field = branches.isNotEmpty;
    if (!field) {
      for (final c in classes) {
        if (c['kind'] == 'room') continue;
        final mode = SchoolRecords.str(c['mode']);
        if (mode == 'field' ||
            (mode.isEmpty &&
                (SchoolRecords.str(c['branch']).isNotEmpty ||
                    gradeLevel(c['grade'] ?? c['name']) >= 10))) {
          field = true;
          break;
        }
      }
    }
    return SchoolStructure(
      level: '',
      fieldBased: field,
      branches: branches,
      fields: fields,
    );
  }
}
