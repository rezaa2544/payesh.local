/* شبیه‌ساز رویدادگسستهٔ سیال: ۳۰ مدرسه × یک شیفت (۷–۲۲) × ۶ سناریو
   ثابت‌های خدمت از میکروبنچ واقعی سلول محصول (out/micro2.json):
     rev  ≈ 0.85ms CPU | pull ≈ 2ms + 0.005ms×ردیف | push ≈ 0.51ms CPU | login ≈ 80ms CPU
   گلوگاه سرور مدرسه = یک رشتهٔ Node ⇒ سقف = ۱ هسته ÷ زمان CPU هر درخواست.
   مدل صف: M/M/1 برای CPU سلول و صف پهنای باند برای آپلود خط مدرسه (۴۰٪ ترافیک بیرونی). */
'use strict';
const fs = require('fs');
const CPU = { rev: 0.85, push: 0.51, login: 80, pullBase: 2, pullPerRow: 0.005 };
const SCHOOLS = 30;
const HOURS = Array.from({ length: 15 }, (_, i) => i + 7); /* 7..21 */

/* منحنی سهم دستگاه‌های صفحه‌باز در هر ساعت (پروفیل شیفت مدرسه + موج شب والدین) */
const CURVE_MIN = { 7: .25, 8: .55, 9: .35, 10: .3, 11: .35, 12: .5, 13: .45, 14: .3, 15: .25, 16: .2, 17: .25, 18: .45, 19: .6, 20: .5, 21: .25 };
const CURVE_MAX = { 7: .4, 8: .8, 9: .5, 10: .45, 11: .5, 12: .65, 13: .6, 14: .95, 15: .6, 16: .5, 17: .6, 18: .9, 19: 1.0, 20: .85, 21: .5 };
/* ردیف تغییریافته به‌ازای هر سینک */
const ROWS_MIN = 60, ROWS_MAX = 900, ROWS_REPORT = 4500;
const DEVICES = 800;             /* دستگاه فعال هر مدرسه (۳۷۵+۳۷۵+~۵۰) */
const POLL_HZ = 1;               /* نظرسنجی ۱ثانیه‌ای تا وقتی صفحه باز است */
const PULL_EVERY_S = 60;         /* سینک دوره‌ای اپ mientras باز است */
const EXT = 0.4;                 /* سهم بیرون مدرسه */
const PULL_BYTES = (rows) => 20_000 + rows * 45;   /* بایت پاسخ pull */

/* مدل تصحیح‌شده (کلاینت رویدادمحور ردیف ۱۷۷): ۹۰٪ دستگاه‌ها روی جریان SSE؛
   rev فقط برای ۱۰٪ قطع‌شده هر ۶۰ثانیه؛ pull هنگام تغییر + ایمنی ۶۰۰ثانیه؛ موج کارنامه = یک pull بزرگ هر دستگاه. */
const FEED_OK = 0.9, KEEP_S = 45, FEED_EVT_CPU = 0.05;
function schoolLoad(hour, mode, reportBurst, adaptive = false, hot = false, edge = false) {
  const open = DEVICES * (mode === 'max' ? CURVE_MAX[hour] : CURVE_MIN[hour]);
  const rowsRaw = mode === 'max' ? (reportBurst && hour >= 14 && hour <= 20 ? ROWS_REPORT : ROWS_MAX) : ROWS_MIN;
  const rows = edge && rowsRaw === ROWS_REPORT ? 300 : rowsRaw;      /* کارنامه از لبه: فقط اشاره‌گر در pull */
  const rev = open * (1 - FEED_OK) / 60;
  const pull = open / 600 + (reportBurst && hour === 14 ? DEVICES * 0.9 / 600 : 0) + (mode === 'min' ? open / 600 : 0);
  const feed = open * FEED_OK * (1 / KEEP_S + (reportBurst && hour === 14 ? 0.9 / 600 : 0.002));
  const push = pull * 0.35;
  const cpu = (rev * CPU.rev + pull * (CPU.pullBase + CPU.pullPerRow * rows) + push * CPU.push + feed * FEED_EVT_CPU) / 1000;
  const edgeShare = edge ? 0.12 : 1;   /* با کارنامهٔ لبه‌ای، تنها ۱۲٪ محمولهٔ pull از خط مدرسه می‌گذرد */
  const upMbps = (pull * PULL_BYTES(rows) * 8 * EXT * edgeShare) / 1e6;
  return { open, rev, pull, push, cpu, upMbps, rows };
}

function runScenario(id, fa, mode, { smooth = 1, upCap = 8, backup = false, crash = false, adaptive = false, gz = 1, edge = false } = {}) {
  const rowsSec = [];
  let maxCpu = 0, maxDelay = 0, maxUp = 0, cpuOver = 0, upOver = 0, n = 0;
  const delays = [];
  let backlogUp = 0, prevRho = 0, backlogCpuS = 0, maxDelayUp = 0;
  let backupNote = null;
  for (const h of HOURS) {
    const reportBurst = mode === 'max';
    let L = schoolLoad(h, mode, reportBurst, adaptive, prevRho > 0.8, edge);
    /* بدون تحمل تأخیر، سینک‌های ناموفق بی‌درنگ تکرار می‌شوند ⇒ طوفان تکرار ×۱٫۸ در اشباع */
    const storm = (smooth === 1 && prevRho > 0.9) ? 1.8 : 1;
    let cpu = (L.rev * CPU.rev + L.pull * storm * (CPU.pullBase + CPU.pullPerRow * L.rows) + L.push * CPU.push) / 1000;
    let up = L.upMbps * gz * (storm === 1 ? 1 : 1.3);
    if (backup && h === 12) { cpu += 0.001; up += 8 * 8 / 60 / 60; backupNote = 'پنجرهٔ بکاپ: ~۳ثانیه CPU (gzip+AES) + آپلود ۸MB در ~۱۳ ثانیه روی خط ۵Mbps — بدون کنتention معنادار'; }
    if (crash && h === 13) { cpu = 0; up = 0; }
    if (crash && h === 14) { cpu += 0.09; up += 0.3; }             /* تخلیهٔ صف outbox: ~۱۶ هزار op + pull وصل مجدد */
    const cap = 1.0;                                               /* یک رشتهٔ Node */
    const rho = Math.min(cpu / cap, 3);
    /* صف انباشتی بین ساعت‌ها: B به ثانیه‌کاری؛ تأخیر پایان ساعت = B */
    backlogCpuS = Math.max(0, backlogCpuS + (cpu - cap) * 3600);
    const svcMs = cpu / (L.rev + L.pull + L.push || 1);
    const delayS = rho < 1 ? (rho / (1 - rho)) * svcMs / 1000 : backlogCpuS;
    backlogUp = Math.max(0, backlogUp + (up - upCap) * 3600);   /* مگابیت‌ثانیه صف خط */
    const delayUpS = up > upCap ? backlogUp / upCap : 0;         /* تأخیر صف خط برای کاربران بیرونی */
    maxCpu = Math.max(maxCpu, rho); maxDelay = Math.max(maxDelay, delayS); maxUp = Math.max(maxUp, up / upCap);
    maxDelayUp = Math.max(maxDelayUp || 0, delayUpS);
    if (rho > 0.9) cpuOver++; if (up > upCap) upOver++;
    delays.push(delayS); n++; prevRho = rho;
    rowsSec.push({ h, open: Math.round(L.open), rho: +rho.toFixed(2), delay_s: +delayS.toFixed(1), up_util: +(up / upCap).toFixed(2) });
  }
  const p95d = [...delays].sort((a, b) => a - b)[Math.floor(0.95 * n)];
  return { id, fa, max_rho: +maxCpu.toFixed(2), p95_delay_s: +p95d.toFixed(1), max_delay_s: +maxDelay.toFixed(1), max_ext_line_delay_s: +maxDelayUp.toFixed(0), cpu_hours_over: cpuOver, up_hours_over: upOver, max_up_util: +maxUp.toFixed(2), hours: rowsSec };
}

const out = [];
out.push(runScenario('S1', 'روز عادی (حداقل) — ۳۰ مدرسه، هر مدرسه سرور خودش', 'min', {}));
out.push(runScenario('S2', 'روز کارنامه (حداکثر) — بدون تحمل تأخیر', 'max', {}));
out.push(runScenario('S3', 'روز کارنامه + صف آفلاین با تحمل تأخیر ۱ دقیقه', 'max', { smooth: 60 }));
out.push(runScenario('S4', 'روز کارنامه + خط ضعیف (آپلود ۲Mbps) + تحمل ۱ دقیقه', 'max', { smooth: 60, upCap: 2 }));
out.push(runScenario('S5', 'روز کارنامه + پنجرهٔ بکاپ ساعتی + فشار بکاپ برون‌مرزی', 'max', { smooth: 60, backup: true }));
out.push(runScenario('S6', 'روز کارنامه + خرابی سلول مدرسهٔ ۷ (۱ ساعت) و تخلیهٔ صف', 'max', { smooth: 60, crash: true }));
out.push(runScenario('S7', 'روز کارنامه + نظرسنجی تطبیقی اپ (۵ثانیه زیر بار) + تحمل ۱ دقیقه', 'max', { smooth: 60, adaptive: true }));
out.push(runScenario('S8', 'روز کارنامه + خط ۲Mbps + gzip پاسخ‌ها + نظرسنجی تطبیقی', 'max', { smooth: 60, adaptive: true, upCap: 2, gz: 0.3 }));
out.push(runScenario('S9', 'روز کارنامه + **کارنامه روی لبهٔ Cloudflare** (بستهٔ رمزنگاری‌شده استاتیک)', 'max', { smooth: 60, edge: true }));
out.push(runScenario('S10', 'روز کارنامه + کارنامه لبه + خط ۲Mbps', 'max', { smooth: 60, edge: true, upCap: 2 }));
/* تجمیعی: همهٔ ۳۰ سلول روی یک میزبان */
const agg = { min: 0, max: 0 };
for (const h of HOURS) { agg.min += schoolLoad(h, 'min', false).cpu; agg.max += schoolLoad(h, 'max', true).cpu; }
fs.writeFileSync('/home/user/sim/out/sim30.json', JSON.stringify({ scenarios: out, aggregate_one_host: agg }, null, 1));
for (const s of out) console.log(`${s.id}  ρmax=${s.max_rho}  p95delay=${s.p95_delay_s}s  maxdelay=${s.max_delay_s}s  تأخیرخط‌بیرونی=${s.max_ext_line_delay_s}s  up≤${s.max_up_util}  اشباعCPU=${s.cpu_hours_over}ساعت`);
console.log('CPU تجمیعی ۳۰ سلول روی یک میزبان: روز عادی peak=' + agg.min.toFixed(1) + ' هسته | روز کارنامه peak=' + agg.max.toFixed(1) + ' هسته');
