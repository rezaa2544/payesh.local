'use strict';
/* ═══════════════════════════════════════════════════════════
   ردیف ۱۹۷ (Q12 / F27، F29) — پیام ولی به مدرسه/دبیر/مشاور، نوبت مشاوره، و جلسه‌های مشاور.

   کالکشن تازه:
     parent_msgs { student_id, parent_id (مُهرِ سرور = نویسندهٔ ولی), to: school|teacher|counselor,
                   teacher_id (فقط وقتی to=teacher؛ از برنامهٔ کلاسِ فرزند — ولی نام دبیر را نمی‌بیند،
                   «دبیرِ <درس>» را می‌بیند), subject_id?, kind: message|appointment, text,
                   want_date? (روزِ دلخواهِ نوبت)، reply?, replied_by (مُهرِ سرور),
                   appt_date?, appt_time? (نوبتِ قطعی)، status: open|answered|scheduled|closed }
     خواندن: مدیر همه؛ ولی ردیف‌های فرزندان خودش (هر دو ولی)؛ دبیر فقط to=teacher و teacher_id=خودش؛
             مشاور فقط to=counselor.
     نوشتن: ولی فقط می‌سازد (open، بی‌پاسخ و بی‌نوبت) و تا وقتی باز است متن خودش را ویرایش می‌کند؛
            گیرنده (دبیرِ همان پیام، مشاور، مدیر) فقط پاسخ/وضعیت/نوبت را می‌گذارد — متن، فرزند و
            گیرنده عوض نمی‌شود؛ مشاور خودش هم برای ولیِ هر دانش‌آموز نوبت می‌گذارد
            (kind=appointment، status=scheduled).

   counselor_notes (موجود؛ فقط مشاور می‌خواند): kind = session (جلسهٔ خوداقدام/ارجاعی) | guidance
     (هدایت تحصیلی پایهٔ نهم/دهم با رشتهٔ پیشنهادی track)؛ date، text، ref_id?
   ═══════════════════════════════════════════════════════════ */

const MSG_TO = ['school', 'teacher', 'counselor'];
const MSG_KINDS = ['message', 'appointment'];
const MSG_STATUSES = ['open', 'answered', 'scheduled', 'closed'];
/* آنچه گیرنده می‌گذارد — ولی هرگز */
const REPLY_FIELDS = ['reply', 'replied_by', 'appt_date', 'appt_time'];
/* آنچه پس از ساخته‌شدن برای غیرمدیر ثابت است */
const FIXED_FIELDS = ['student_id', 'parent_id', 'to', 'teacher_id', 'kind', 'text'];
const NOTE_KINDS = ['session', 'guidance'];
/* رشته‌های هدایت تحصیلی پایهٔ نهم (نظری، فنی‌وحرفه‌ای، کاردانش) */
const GUIDANCE_TRACKS = ['ریاضی و فیزیک', 'علوم تجربی', 'علوم انسانی', 'علوم و معارف اسلامی', 'فنی‌وحرفه‌ای', 'کاردانش'];
const LIMITS = { text: 1000, reply: 1000, note: 2000 };
/* ردیف ۱۹۷ (Q13 / F39) — هدایت تحصیلی پایهٔ نهم (آیین‌نامهٔ هدایت تحصیلی، شورای عالی آموزش و پرورش،
   جلسهٔ ۹۲۷): برای هر رشته ۱۰۰ امتیاز = عملکرد تحصیلی ۳۵ + آزمون‌های مشاوره‌ای (رغبت و توانایی) ۳۰ +
   نظر مشاور ۱۰ + علاقهٔ دانش‌آموز ۱۰ + نظر دبیران ۱۰ + نظر اولیا ۵. هر مؤلفه از ۰ تا ۱۰۰ (درصد)
   ثبت می‌شود و جمع وزنی امتیاز آن رشته است؛ عملکرد تحصیلی = میانگین وزنی نمره‌ها (هفتم ۱، هشتم ۱،
   نهم ۳) ÷ ۲۰ × ۱۰۰. */
const GUIDANCE_WEIGHTS = Object.freeze({ academic: 35, tests: 30, counselor: 10, student: 10, teachers: 10, parents: 5 });
const GUIDANCE_PARTS = Object.freeze(Object.keys(GUIDANCE_WEIGHTS));

function pct(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0)).replace('٫', '.'));
  return isFinite(n) ? n : NaN;
}
/* '' = درست (scores تهی هم درست است: یادداشت هدایت بدون امتیاز) */
function guidanceIssue(scores) {
  if (scores == null) return '';
  if (typeof scores !== 'object' || Array.isArray(scores)) return 'bad_guidance';
  for (const k of Object.keys(scores)) if (!GUIDANCE_PARTS.includes(k)) return 'bad_guidance';
  for (const k of GUIDANCE_PARTS) {
    const v = pct(scores[k]);
    if (v == null) continue;
    if (Number.isNaN(v) || v < 0 || v > 100) return 'bad_guidance';
  }
  return '';
}
/* امتیاز رشته از ۱۰۰ (دو رقم اعشار) — فقط وقتی هر شش مؤلفه ثبت شده؛ وگرنه null */
function guidanceTotal(scores) {
  if (!scores || guidanceIssue(scores)) return null;
  let t = 0;
  for (const k of GUIDANCE_PARTS) {
    const v = pct(scores[k]);
    if (v == null) return null;
    t += v * GUIDANCE_WEIGHTS[k] / 100;
  }
  return Math.round(t * 100) / 100;
}
/* عملکرد تحصیلی (۰ تا ۱۰۰) از میانگین هفتم/هشتم/نهم (هر کدام ۰ تا ۲۰ یا null) با ضریب ۱/۱/۳ */
function guidanceAcademic(avg7, avg8, avg9) {
  const parts = [[avg7, 1], [avg8, 1], [avg9, 3]].filter(([v]) => v != null && v !== '' && isFinite(Number(v)));
  if (!parts.length) return null;
  const w = parts.reduce((a, [, k]) => a + k, 0);
  const avg = parts.reduce((a, [v, k]) => a + Number(v) * k, 0) / w;
  return Math.round(avg / 20 * 100 * 100) / 100;
}

const str = (v) => (v == null ? '' : String(v)).trim();
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z'));
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const empty = (v) => v == null || str(v) === '';
const posInt = (v) => v != null && /^\d{1,15}$/.test(String(v)) && Number(v) > 0;

/* شکل ردیف parent_msgs برای همهٔ نقش‌ها (مدیر هم) — '' یعنی درست */
function msgIssue(row) {
  if (!row) return '';
  if (!posInt(row.student_id)) return 'student_required';
  if (!MSG_TO.includes(str(row.to))) return 'bad_to';
  if (!MSG_KINDS.includes(str(row.kind || 'message'))) return 'bad_kind';
  if (str(row.to) === 'teacher' ? !posInt(row.teacher_id) : !empty(row.teacher_id)) return 'teacher_required';
  if (str(row.kind) === 'appointment' && str(row.to) === 'teacher') return 'bad_to';
  const t = str(row.text);
  if (!t) return 'text_required';
  if (t.length > LIMITS.text) return 'text_too_long';
  if (str(row.reply).length > LIMITS.reply) return 'text_too_long';
  if (!empty(row.want_date) && !isDate(row.want_date)) return 'bad_date';
  if (!empty(row.appt_date) && !isDate(row.appt_date)) return 'bad_date';
  if (!empty(row.appt_time) && !isTime(row.appt_time)) return 'bad_time';
  if (!empty(row.appt_time) && empty(row.appt_date)) return 'bad_date';
  const st = str(row.status || 'open');
  if (!MSG_STATUSES.includes(st)) return 'bad_status';
  if (st === 'scheduled' && (str(row.kind) !== 'appointment' || empty(row.appt_date))) return 'appt_required';
  return '';
}

/* ولی: فقط «باز»، بی‌پاسخ و بی‌نوبت — '' یعنی درست */
function parentMsgIssue(row, existing) {
  if (row && row !== existing) {
    if (!empty(row.status) && str(row.status) !== 'open') return 'approval_denied';
    for (const f of REPLY_FIELDS) if (!empty(row[f])) return 'approval_denied';
  }
  if (existing && str(existing.status || 'open') !== 'open') return 'msg_answered';
  return '';
}

/* غیرمدیرِ گیرنده (و ولیِ ویرایشگر): فیلدهای ثابت عوض نمی‌شوند. row ممکن است وصله باشد
   (store.update ادغام می‌کند) — فقط فیلدهایی که آمده‌اند سنجیده می‌شوند. skip: فیلدهایی که آزادند. */
function fixedChanged(row, existing, skip) {
  if (!row || !existing || row === existing) return '';
  const free = new Set(skip || []);
  for (const f of FIXED_FIELDS) {
    if (free.has(f) || row[f] === undefined) continue;
    if (str(row[f]) !== str(existing[f])) return 'msg_fixed';
  }
  return '';
}

/* گیرندهٔ این پیام کیست؟ (مدیر همه را می‌گیرد) */
function isRecipient(role, uid, row) {
  if (!row) return false;
  if (role === 'manager') return true;
  if (role === 'teacher') return str(row.to) === 'teacher' && Number(row.teacher_id) === Number(uid);
  if (role === 'counselor') return str(row.to) === 'counselor';
  return false;
}

/* شکل counselor_notes — '' یعنی درست (ردیف‌های قدیمیِ بی‌kind = جلسه) */
function noteIssue(row) {
  if (!row) return '';
  if (!posInt(row.student_id)) return 'student_required';
  const k = str(row.kind || 'session');
  if (!NOTE_KINDS.includes(k)) return 'bad_kind';
  if (!empty(row.date) && !isDate(row.date)) return 'bad_date';
  const t = str(row.text != null ? row.text : row.note);
  if (!t && k === 'session') return 'text_required';
  if (t.length > LIMITS.note) return 'text_too_long';
  if (k === 'guidance' && !GUIDANCE_TRACKS.includes(str(row.track))) return 'bad_track';
  if (row.scores != null && k !== 'guidance') return 'bad_guidance';
  const gi = guidanceIssue(row.scores);
  if (gi) return gi;
  return '';
}

module.exports = {
  MSG_TO, MSG_KINDS, MSG_STATUSES, REPLY_FIELDS, FIXED_FIELDS, NOTE_KINDS, GUIDANCE_TRACKS, LIMITS,
  msgIssue, parentMsgIssue, fixedChanged, isRecipient, noteIssue,
  GUIDANCE_WEIGHTS, GUIDANCE_PARTS, guidanceIssue, guidanceTotal, guidanceAcademic,
};
