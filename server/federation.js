'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۱۶ — توزیع هوشمند و خودتنظیم بار پردازش بین سیستم‌های روشن
   (تصمیم مالک ۲۰۲۶-۱۱-۲۹):
     «میزان پردازش سیستم های مدارس باید طوری باشه پردازش روی سیستم های روشن
       تقسیم بشه تا سیستم ها بهشون فشار نیاد … فقط وقتی مجبور بودیم و سیستم های
       کمی در مدار بودن اونوقت به طور موقت حجم پردازششون رو میبریم بالا.
       اینو باید هوشمندانه در برنامه طراحی کنی طوریکه برنامه خودش بفهمد.»
     «دیتابیس آروان … فقط و فقط در صورت نبود هیچ کدام از زیرساخت های پردازش،
       کار پردازش رو انجام میده.»

   ورودی: واحدهای پردازشی روشن (حضور/presence مدرسه‌ها + کمک‌کننده‌های کمکی
   Cloudflare / GitHub Actions) و تقاضای معلقِ همان لحظه.
   خروجی: «برنامهٔ واگذاری» قطعی (deterministic) با reason-codeهای صریح.

   قوانین (مو به مو از تصمیم مالک):
     F-1  مدرسه‌ها همیشه اولویت دارند (مدار اصلی پردازش).
     F-2  Cloudflare/GitHub فقط «کمکی»: فقط اگر ظرفیت مؤثر مدرسه‌ها کفاف ندهد.
     F-3  پشتیبان ابری هرگز پردازش نمی‌کند مگر هیچ واحد پردازشی روشن دیگری نباشد؛
          آن‌هم با flag صریح usedBackup + reason=backup_last_resort.
     F-4  واحد کم → بوست موقت فقط برای مدرسه‌ها تا سقف +۵۰٪ و فقط در
          تنگنای واقعی؛ با روشن‌شدن واحدهای بیشتر، بوست صفر می‌شود.
     F-5  هیسترزیس: تغییر سطح بوست نیازمند MIN_SAMPLES نمونهٔ پیاپی پایدار
          است؛ زیر آن، سطح قبلی حفظ می‌شود (ضد نوسان).
     F-6  تقسیم متناسب با ظرفیت آزادِ هر واحد، دور اول تا سقف بهره‌برداری
          TARGET_UTIL (آرامش سیستم‌ها) و دور دوم تا ظرفیت کامل؛ واگذاریِ مازاد
          «overflow» اعلام می‌شود — هرگز ساکت گم نمی‌شود.
     F-7  هر تقاضا متعلق به یک tenant (school_id) است و برنامه هرگز دو tenant
          را در یک واگذاری قاطی نمی‌کند. کمک‌کننده‌ها فقط واحدهای assistScope=true
          را می‌گیرند؛ در غیر این صورت کار «waiver» (معلقِ صریح) می‌شود نه گم.
   این ماژول هیچ‌چیز را ذخیره/اجرا نمی‌کند — فقط برنامه می‌دهد؛ اجرا با
   هلپرهای مدرسه/کمک‌کننده انجام می‌شود (ردیف ۲۰۵/۲۰۶/۲۰۹/۲۱۱).
   ═══════════════════════════════════════════════════════════════════ */

const TARGET_UTIL = 0.7;          // دور اول واگذاری: حداکثر تا این بهره‌برداری (آرامش مدارس)
const BOOST_MAX = 0.5;            // سقف بوست موقت: حداکثر +۵۰٪ ظرفیت پایه
const MIN_SAMPLES = 3;            // حداقل نمونهٔ پایدار برای تغییر سطح بوست
const SCHOOL = 'school';
const ASSIST = 'assist';          // cloudflare / github — کمکی
const BACKUP = 'backup';
const EPS = 1e-9;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/* F-4: سطح بوست بر اساس تعداد واحدهای مدرسهٔ روشن.
   0 مدرسه → 0 · ۱ → +۵۰٪ · ۲ → +۳۰٪ · ۳ → +۱۵٪ · ≥۴ → 0 */
function boostLevel(schoolOnline) {
  if (schoolOnline <= 0) return 0;
  if (schoolOnline === 1) return 0.5;
  if (schoolOnline === 2) return 0.3;
  if (schoolOnline === 3) return 0.15;
  return 0;
}

/* F-5: هیسترزیس — سطح پیشنهادی فقط با MIN_SAMPLES نمونهٔ پیاپی اعمال می‌شود. */
function applyHysteresis(prevBoost, suggested, stableSamples) {
  if (suggested === prevBoost) return { boost: prevBoost, changed: false, held: false };
  if ((stableSamples || 0) < MIN_SAMPLES) return { boost: prevBoost, changed: false, held: true };
  return { boost: suggested, changed: true, held: false };
}

/* یک «دور» واگذاری: مقدار `amount` کار را بین استخر تقسیم می‌کند؛
   factor = ضریب سقف نسبت به ظرفیت مؤثر (TARGET_UTIL یا ۱). */
function pass(pool, amount, factor, ctx) {
  const entries = [];
  let totalRoom = 0;
  for (const u of pool) {
    const assigned = (ctx.perUnit[u.id] && ctx.perUnit[u.id].assigned) || 0;
    const room = Math.max(0, ctx.eff(u) * factor - assigned);
    if (room > EPS) { entries.push({ u, room }); totalRoom += room; }
  }
  if (entries.length === 0) return amount;
  if (totalRoom >= amount) {
    for (const { u, room } of entries) ctx.take(u, amount * room / totalRoom);
    return 0;
  }
  for (const { u, room } of entries) ctx.take(u, room);
  return amount - totalRoom;
}

/* ورودی:
     units:   [{ id, kind:'school'|'assist'|'backup', capacity:Number>0,
                 inflight:Number≥0|null, online:Boolean,
                 assistScope:Boolean (فقط assist) }]
     demands: [{ tenant:String, jobs:Number≥0, allowAssist:Boolean }]
     state:   { prevBoost:Number (0..BOOST_MAX), stableSamples:Number, backupAllowed:Boolean }
   خروجی:
     { plan:[{unitId, tenant, jobs, boosted}],
       perUnit:{id:{assigned, baseCap, boostedCap, util}},
       usedAssist:Boolean, usedBackup:Boolean,
       overflow:[{tenant, jobs}], waiver:[{tenant, jobs}],
       boostFactor:Number, reasons:[String] } */
function planFederation(units, demands, state) {
  const st = state || {};
  const reasons = [];
  const prevBoost = clamp(Number(st.prevBoost) || 0, 0, BOOST_MAX);
  const stableSamples = Number(st.stableSamples) || 0;
  const backupAllowed = st.backupAllowed === true;

  const online = (Array.isArray(units) ? units : []).filter(u => u && u.online === true
    && Number.isFinite(u.capacity) && u.capacity > 0);
  const schoolUnits = online.filter(u => u.kind === SCHOOL);
  const assistUnits = online.filter(u => u.kind === ASSIST);
  const backupUnit = online.find(u => u.kind === BACKUP) || null;

  // ── F-4/F-5: بوست موقت فقط در تنگنای واقعی، با هیسترزیس ──
  const suggested = clamp(boostLevel(schoolUnits.length), 0, BOOST_MAX);
  const hy = applyHysteresis(prevBoost, suggested, stableSamples);
  const boost = hy.boost;
  if (hy.changed) reasons.push('boost_changed_to_' + boost.toFixed(2));
  else if (hy.held) reasons.push('boost_held_hysteresis');

  // ظرفیت «آزاد» هر واحد (مدرسه‌ها بوست می‌گیرند؛ بوست روی ظرفیت پایه است)
  const eff = (u) => {
    const f = u.kind === SCHOOL ? (1 + boost) : 1;
    return Math.max(0, u.capacity * f - Math.max(0, Number(u.inflight) || 0));
  };

  const plan = [];
  const perUnit = {};
  const overflow = [];
  const waiver = [];
  let usedAssist = false, usedBackup = false;

  const take = (u, tenant, jobs, boosted) => {
    perUnit[u.id] = perUnit[u.id] || {
      assigned: 0,
      baseCap: u.capacity,
      boostedCap: u.capacity * (u.kind === SCHOOL ? 1 + boost : 1),
      util: 0,
      boosted: !!(boosted && u.kind === SCHOOL),
    };
    perUnit[u.id].assigned += jobs;
    plan.push({ unitId: u.id, tenant, jobs, boosted: !!(boosted && u.kind === SCHOOL) });
  };

  const distribute = (pool, tenant, jobs, boosted) => {
    const ctx = {
      perUnit, eff,
      take: (u, amount) => take(u, tenant, amount, boosted),
    };
    let left = pass(pool, jobs, TARGET_UTIL, ctx);           // دور اول: تا سقف آرامش
    if (left > EPS) left = pass(pool, left, 1.0, ctx);        // دور دوم: تا ظرفیت کامل
    return left;
  };

  for (const d of (Array.isArray(demands) ? demands : [])) {
    const tenant = String((d && d.tenant) || '');
    const jobs = Math.max(0, Number(d && d.jobs) || 0);
    if (!jobs) continue;
    const allowAssist = d.allowAssist === true;

    // ── F-1: اول مدار مدرسه‌ها ──
    let left = distribute(schoolUnits, tenant, jobs, boost > 0);

    // ── F-2: کمکی فقط اگر مدرسه‌ها کفاف ندادند و tenant مجاز کرده باشد ──
    if (left > EPS && allowAssist) {
      const assistPool = assistUnits.filter(u => u.assistScope === true);
      if (assistPool.length) {
        const before = left;
        left = distribute(assistPool, tenant, left, false);
        if (left < before - EPS) { usedAssist = true; reasons.push('assist_engaged_for_' + tenant); }
      }
    } else if (left > EPS && !allowAssist && assistUnits.length) {
      // ── F-7: کارِ بدون مجوز کمکی «معلق صریح» است، نه گم‌شده ──
      waiver.push({ tenant, jobs: left });
      reasons.push('waiver_assist_not_allowed_for_' + tenant);
      left = 0;
    }

    // ── F-3: آروان فقط وقتی هیچ واحد پردازشی دیگری روشن نباشد ──
    if (left > EPS && !schoolUnits.length && !assistUnits.length) {
      if (backupAllowed && backupUnit) {
        take(backupUnit, tenant, left, false);
        usedBackup = true;
        reasons.push('backup_last_resort_for_' + tenant);
        left = 0;
      } else {
        reasons.push('backup_not_allowed');
      }
    }

    if (left > EPS) overflow.push({ tenant, jobs: left });    // هرگز ساکت گم نمی‌شود
  }

  for (const id of Object.keys(perUnit)) {
    const p = perUnit[id];
    p.util = p.boostedCap > 0 ? p.assigned / p.boostedCap : 0;
  }

  return { plan, perUnit, usedAssist, usedBackup, overflow, waiver, boostFactor: 1 + boost, reasons };
}

module.exports = { planFederation, boostLevel, applyHysteresis, TARGET_UTIL, BOOST_MAX, MIN_SAMPLES, SCHOOL, ASSIST, BACKUP };



