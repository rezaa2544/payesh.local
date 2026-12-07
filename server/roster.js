'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۱۳ — هویت دانش‌آموز و «عضویت در فهرست» یک قاعده برای همهٔ امکانات

   چرا: در مدرسهٔ رشته‌محور (هنرستان) دانش‌آموز می‌تواند «پایه + رشته» داشته
   باشد و هنوز به هیچ کلاسی وصل نشده باشد (`class_id` خالی). صفحهٔ حضور و
   غیابِ اپ بومی همین را از قبل می‌فهمید (`fieldGroupMember` در
   `apps/payesh/packages/payesh_sync/lib/src/classes.dart`)، אבל نمره و
   گزارش‌ها فقط `class_id` را می‌دیدند ⇒ دبیرِ همان گروه در نمره‌ها «هیچ
   دانش‌آموزی» نداشت و اسکوپ ابری (Gateway) هم فقط کلاس‌های `class_id`
   را می‌شناخت. نتیجه: یک دانش‌آموز در یک امکان عضو بود و در امکان دیگر نه.

   این ماژول تنها مرجعِ «عضویت» است (سرور محلی و ابری هر دو از آن
   می‌خوانند؛ SQL ابری در `server/scope.js`):
     • `memberOfClass(cls, user)` — دانش‌آموزِ همین کلاس/گروه:
         - `class_id` دارد ⇒ فقط همان کلاس (مثل اپ بومی)؛
         - ندارد ⇒ گروه «پایه + رشته» (کلاسِ غیراتاق با پایه و رشتهٔ هر دو)
           و دانش‌آموزِ «نیازمند پیگیری» عضو هیچ گروهی نیست.
     • `userCohort` — «پایه + رشته» با همان قاعدهٔ نامِ کانونیک اپ:
       اول پایه/رشتهٔ کلاس، بعد پایه/رشتهٔ خودِ دانش‌آموز
       (`studentGradeOf`/`studentBranchOf`).
     • یکسان‌سازی: «نقشه‌کشی» = «نقشه کشی»، «یازدهم» = «۱۱»، «۱۰» = ۱۰
       (همان `sameGrade`/`sameBranch` اپ؛ ردیف ۱۹۷-Q04/۲۰۴).

   هیچ مجوزی این‌جا صادر نمی‌شود: این فقط «چه کسی عضو کدام گروه است» را
   می‌گوید؛ تصمیم دسترسی همچنان در `server/policy.js` و `server/scope.js`
   با همان اسکوپ نقش و مستأجر گرفته می‌شود.
   ═══════════════════════════════════════════════════════════════════ */

/* واژهٔ بلندتر اول: «یازدهم» ۱۱ است نه ۱۰ */
const GRADE_WORDS = [['دوازدهم', 12], ['یازدهم', 11], ['دهم', 10], ['نهم', 9], ['هشتم', 8],
  ['هفتم', 7], ['ششم', 6], ['پنجم', 5], ['چهارم', 4], ['سوم', 3], ['دوم', 2], ['اول', 1]];

/** کلید یکسان: حروف عربی/فارسی، نیم‌فاصله، فاصله و نشانه‌ها نامی را جدا نمی‌کنند */
function key(v) {
  return String(v == null ? '' : v)
    .replace(/[ىي]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u200c\s_\-.:،؛/\\()[\]{}]+/g, '')
    .toLowerCase();
}

/** شمارهٔ پایه ۱..۱۲ (ارقام فارسی/عربی هم پذیرفته می‌شوند)؛ ۰ = پایه نیست */
function gradeLevel(v) {
  const t = key(v)
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!t) return 0;
  for (const [w, n] of GRADE_WORDS) if (t.indexOf(w) > -1) return n;
  const m = t.match(/^(\d{1,2})$/);
  return m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? Number(m[1]) : 0;
}

/** «رشته» روی دانش‌آموز: `field` مقدم است، بعد `branch` (همان اپ و structure-repair) */
function branchOf(u) {
  if (!u) return '';
  const f = String(u.field == null ? '' : u.field).trim();
  return f || String(u.branch == null ? '' : u.branch).trim();
}

function isRoom(c) { return !!c && String(c.kind == null ? '' : c.kind) === 'room'; }
function isStudent(u) { return !!u && String(u.role == null ? '' : u.role) === 'student'; }
function intId(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; }
/** دانش‌آموز فعال (غیرفعال/حذف‌شده عضو هیچ فهرستی نیست — مثل اپ بومی) */
function inRoster(u) { return isStudent(u) && u.active !== false && u.deleted !== true; }
/** «نیازمند پیگیری» منتظر مدیر است، نه عضو یک گروه خودکار */
function needsFollowup(u) { return String((u && u.followup_reason) || '').trim().length > 0; }

/** یک پایه: «پایه دهم»/«۱۰»/«10»/«دهم» یکی‌اند */
function sameGrade(a, b) {
  const la = gradeLevel(a), lb = gradeLevel(b);
  if (la > 0 || lb > 0) return la === lb;
  const ka = key(a);
  return ka.length > 0 && ka === key(b);
}
/** یک رشته: فاصله و املای عربی/فارسی فرقی نمی‌کند */
function sameBranch(a, b) {
  const ka = key(a);
  return ka.length > 0 && ka === key(b);
}

/** کلید کانونیک «پایه|رشته»؛ بدون رشته (یا بدون پایه) هیچ گروهی نیست ⇒ null */
function cohortKey(grade, branch) {
  const b = key(branch);
  if (!b) return null;
  const lvl = gradeLevel(grade);
  const g = lvl > 0 ? '#' + lvl : key(grade);
  if (!g) return null;
  return g + '|' + b;
}

/** گروه یک کلاس: فقط کلاسِ دانش‌آموزی با پایه و رشتهٔ هر دو (اتاق هرگز) */
function classCohort(c) {
  if (!c || isRoom(c)) return null;
  const g = String(c.grade == null ? '' : c.grade).trim();
  const b = String(c.branch == null ? '' : c.branch).trim();
  if (!g || !b) return null;
  return cohortKey(g, b);
}
function isFieldClass(c) { return classCohort(c) !== null; }

/** پایه/رشتهٔ مؤثر: اول کلاس (اگر دانش‌آموز کلاس دارد)، بعد خودِ دانش‌آموز */
function effectiveGrade(u, cls) {
  const cg = cls && !isRoom(cls) ? String(cls.grade == null ? '' : cls.grade).trim() : '';
  return cg || String((u && u.grade) == null ? '' : (u && u.grade)).trim();
}
function effectiveBranch(u, cls) {
  const cb = cls && !isRoom(cls) ? String(cls.branch == null ? '' : cls.branch).trim() : '';
  return cb || branchOf(u);
}

/** «پایه + رشته»ی مؤثر یک کاربر؛ کلاس اختیاری است (اگر دارد، همان مقدم است) */
function userCohort(u, cls) {
  return cohortKey(effectiveGrade(u, cls), effectiveBranch(u, cls));
}

/** آیا این دانش‌آموز عضو این کلاس/گروه است؟ (تنها قاعدهٔ عضویت) */
function memberOfClass(cls, u, opts) {
  if (!cls || !u || !inRoster(u)) return false;
  const cid = intId(u.class_id);
  if (cid) return cid === intId(cls.id);
  if (isRoom(cls)) return false;
  if (needsFollowup(u) && !(opts && opts.includeFollowup)) return false;
  const cc = classCohort(cls);
  return cc !== null && userCohort(u) === cc;
}

/** دانش‌آموز عضو یکی از گروه‌های این دبیر است؟ (کلاس یا «پایه + رشته») */
function memberOfGroups(groups, u) {
  if (!groups || !inRoster(u)) return false;
  const cid = intId(u.class_id);
  if (cid) return groups.classIds.has(cid);
  if (needsFollowup(u)) return false;
  const uc = userCohort(u);
  return uc !== null && groups.cohorts.has(uc);
}

/* سقف پیمایش (فقط برای زمان‌بندیِ یک سرور مدرسه؛ از این بیشتر یعنی دادهٔ
   ناسالم، نه یک مدرسه) */
const MAX_ROWS = 200000;

/**
 * گروه‌های یک دبیر: کلاس‌های برنامهٔ هفتگی + کلاس خودش + کلاس‌های
 * «پایه + رشته»ای که برنامه‌اش بدون `class_id` نام برده، و دانش‌آموزان همان‌ها
 * (با `class_id` یا — اگر ندارند — با همان پایه/رشته).
 * خروجی: { classIds:Set<int>, cohorts:Set<string>, students:Set<int> }
 */
function teacherGroups(store, user) {
  const classIds = new Set();
  const cohorts = new Set();
  const uid = intId(user && user.id);
  const addClass = (v) => { const id = intId(v); if (id) classIds.add(id); };
  const addCohort = (v) => { if (v) cohorts.add(v); };

  let schedule = [];
  try { schedule = uid ? store.byRef('schedule', 'ref2', uid) : []; } catch (e) { schedule = []; }
  for (const s of schedule) {
    addClass(s && s.class_id);
    addCohort(cohortKey(s && s.grade, s && (s.branch || s.field)));
  }
  addClass(user && user.class_id);
  /* ردیف ۲۱۳: گروه دبیر فقط از برنامه و کلاسِ خودش می‌آید — نه از
     «پایه/رشته»ی شخصیِ ردیف کاربر (وگرنه یک برچسب، اسکوپ کل گروه را می‌داد). */

  let classes = [];
  try { classes = store.all('classes').slice(0, MAX_ROWS); } catch (e) { classes = []; }
  const byId = new Map();
  for (const c of classes) byId.set(intId(c.id), c);
  /* ردیف ۲۱۳: کلاسِ «پایه + رشته» که دبیر دارد ⇒ گروهش هم مال اوست، پس
     دانش‌آموزِ بی‌کلاسِ همان پایه/رشته هم عضو فهرست است (همان `_isMember`
     حضور و غیاب اپ بومی). */
  for (const id of classIds) {
    const cc = classCohort(byId.get(id));
    if (cc) cohorts.add(cc);
  }
  if (cohorts.size) {
    for (const c of classes) {
      const cc = classCohort(c);
      if (cc && cohorts.has(cc)) addClass(c.id);
    }
  }

  const students = new Set();
  const users = (() => { try { return store.all('users').slice(0, MAX_ROWS); } catch (e) { return []; } })();
  for (const u of users) {
    if (!inRoster(u)) continue;
    const cid = intId(u.class_id);
    if (cid) { if (classIds.has(cid)) students.add(intId(u.id)); continue; }
    if (needsFollowup(u)) continue;
    const uc = userCohort(u);
    if (uc && cohorts.has(uc)) students.add(intId(u.id));
  }
  return { classIds, cohorts, students };
}

/** دانش‌آموزان یک کلاس/گروه (کلاس باید وجود داشته باشد) */
function classMembers(store, cls, opts) {
  const out = [];
  if (!cls) return out;
  let users = [];
  try { users = store.all('users').slice(0, MAX_ROWS); } catch (e) { return out; }
  for (const u of users) if (memberOfClass(cls, u, opts)) out.push(intId(u.id));
  return out;
}

/* ── خلاصهٔ اسکوپ برای قرارداد pull (ردیف ۲۱۳) ─────────────────────────
   همان عضویتی که سرور اعمال می‌کند، با یک نسخهٔ کوتاه. کلاینت با تغییر
   نسخه می‌فهمد عضویت (فهرست کلاس/گروه) عوض شده است. هم Set سرور محلی و
   هم آرایهٔ اسکوپ ابری را می‌پذیرد؛ هیچ دادهٔ هویتی تازه‌ای اضافه نمی‌کند. */
function scopeSummary(scope) {
  const arr = (v) => (v && typeof v[Symbol.iterator] === 'function' ? [...v] : []);
  const ids = (v) => arr(v).map(Number).filter(n => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  const selfId = Number(scope && (scope.selfId != null ? scope.selfId : scope.uid)) || null;
  const body = {
    role: String((scope && scope.role) || ''),
    all: !!(scope && scope.all),
    self_id: selfId,
    class_ids: ids(scope && scope.classIds),
    student_ids: ids(scope && scope.studentIds),
    cohorts: arr(scope && scope.cohorts).map(x => (typeof x === 'string' ? x : cohortKey(x && x.grade, x && x.branch)))
      .filter(Boolean).sort(),
  };
  body.version = require('node:crypto').createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return body;
}

module.exports = {
  GRADE_WORDS,
  key, gradeLevel, branchOf, intId,
  isRoom, isStudent, inRoster, needsFollowup,
  sameGrade, sameBranch, cohortKey,
  classCohort, isFieldClass, effectiveGrade, effectiveBranch, userCohort,
  memberOfClass, memberOfGroups, teacherGroups, classMembers,
  scopeSummary,
};
