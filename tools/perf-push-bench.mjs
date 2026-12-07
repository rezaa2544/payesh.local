#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   ابزار بنچمارک مسیر push/pull (سنجش، نه آزمون قبول/رد) — پیوست دوم گزارش عملکرد

   هدف: جدول «قبل/بعد» با همان fixture و همان منابع برای دروازه‌های پذیرش:
     · p50/p95/p99 زمان هر بستهٔ push (فراخوانی مستقیم sync.push — بدون HTTP/TLS
       تا هزینهٔ شبکه با هزینهٔ سرور مخلوط نشود؛ همان روش اندازه‌گیری قبلی)
     · event-loop lag (perf_hooks.monitorEventLoopDelay در پنجرهٔ اندازه‌گیری)
     · CPU فرایند (process.cpuUsage دلتای هر بسته) + COMMIT صریح + ردیف‌های نوشته
     · RSS پیش/پس از اجرا
     · --schools=N: چند مدرسه (چند Store مستقل در یک پروسه) با چرخش رفت‌وبرگشت —
       انصاف بین مدارس (تأخیر مدرسه‌ها در هم‌ریختگی)
     · مسیر pull/304: pull بی‌تغییر (میان‌بُر ردیف ۲۲۸) و pull دارای تغییر،
       هرکدام p50 زمان + ETag ثابت‌بودن دو فراخوانی پیاپی

   fixture: مدرسهٔ آزمون با کلاس‌ها/دانش‌آموزان/دبیر؛ بسته‌ها مخلوط از
   «ساخت حضور/نمرهٔ تازه» و «ویرایش رکورد موجود» — همان توزیع در همهٔ اجراها
   (seed ثابت). فضای uid تازه در هر اجرا (قید دروازهٔ پذیرش).

   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning tools/perf-push-bench.mjs
         [--batches=40] [--ops=30] [--schools=1] [--label=run]
   خروجی: یک خط JSON در پایان (PERF-PUSH-RESULT) + خلاصهٔ خوانا.
   ═══════════════════════════════════════════════════════════════════════ */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
if (!process.env.PAYESH_FIELD_KEYS) {
  process.env.PAYESH_FIELD_KEYS = 'perf-bench:' + require('node:crypto').randomBytes(32).toString('base64');
}
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const sync = require(path.join(ROOT, 'server', 'sync.js'));

const arg = (name, def) => {
  const hit = process.argv.find(a => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const BATCHES = Math.max(1, Number(arg('batches', 40)));
const OPS_PER = Math.max(1, Number(arg('ops', 30)));
const SCHOOLS = Math.max(1, Math.min(8, Number(arg('schools', 1))));
const LABEL = String(arg('label', 'run'));

/* ── شمارندهٔ COMMIT صریح + ردیف‌های نوشته (دلتای جدول‌ها — مستقل از کش گزاره) ── */
function instrument(store) {
  const stats = { commits: 0 };
  const origExec = store.db.exec.bind(store.db);
  store.db.exec = (sql) => {
    if (/^\s*COMMIT\s*;?\s*$/i.test(String(sql))) stats.commits++;
    return origExec(sql);
  };
  return stats;
}
function rowCount(store) {
  const q = (sql) => Number(store.db.prepare(sql).get().n || 0);
  return q('SELECT COUNT(*) AS n FROM records') + q('SELECT COUNT(*) AS n FROM audit') + q('SELECT COUNT(*) AS n FROM sync_log');
}

/* ── fixture ─────────────────────────────────────────────────────────── */
function seed(schoolNo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-push-'));
  const store = openStore(path.join(dir, 'db.sqlite'));
  store.insert('schools', { name: 'مدرسهٔ بنچمارک ' + schoolNo, level: 'متوسطه دوم' }, { id: 1 });
  const classes = [];
  for (let c = 0; c < 6; c++) {
    classes.push(store.insert('classes', { name: 'کلاس ' + (c + 1), grade: 'دهم', kind: 'class', capacity: 40 }, { id: 10 + c }).id);
  }
  const manager = store.insert('users', { name: 'مدیر', role: 'manager', active: true, school_id: 1 }, { id: 1 }).id;
  const students = [];
  for (let s = 0; s < 180; s++) {
    students.push(store.insert('users', {
      name: 'دانش‌آموز ' + s, role: 'student', active: true, school_id: 1,
      class_id: classes[s % classes.length], national_id: '1' + String(10000000 + s),
    }, { id: 100 + s }).id);
  }
  /* رکوردهای موجود برای بخش «ویرایش» بسته‌ها */
  const att = [];
  for (let a = 0; a < 300; a++) {
    att.push(store.insert('attendance', {
      class_id: classes[a % classes.length], student_id: students[a % students.length],
      date: '2026-12-0' + ((a % 5) + 1), status: 'present',
    }, { id: 1000 + a }).id);
  }
  const actor = { user: store.get('users', manager), role: 'manager', device: { id: 'dev-perf' } };
  return { store, actor, classes, students, att, dir };
}

/* ── ساخت بستهٔ عملیات: ~۶۰٪ ساخت تازه، ~۴۰٪ ویرایش موجود ─────────────── */
function makeBatch(fx, seqNo, salt) {
  const ops = [];
  for (let i = 0; i < OPS_PER; i++) {
    const j = (seqNo * OPS_PER + i);
    const cls = fx.classes[j % fx.classes.length];
    const stu = fx.students[j % fx.students.length];
    const uid = 'perf-' + salt + '-' + seqNo + '-' + i;
    if (j % 5 < 3) {
      ops.push({
        uid, collection: 'attendance', type: 'put',
        data: { class_id: cls, student_id: stu, date: '2026-12-05', status: j % 2 ? 'present' : 'absent' },
      });
    } else {
      const id = fx.att[(j * 7) % fx.att.length];
      ops.push({
        uid, collection: 'attendance', type: 'put', id, base_version: fx.store.get('attendance', id)._version,
        data: { status: j % 2 ? 'late' : 'excused' },
      });
    }
  }
  return ops;
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const r1 = (x) => Math.round(x * 10) / 10;
/* Node 24.21.0: با فعال‌بودن monitorEventLoopDelay، شمارندهٔ cpuUsage برای
   همیشه در مقدار پیش از فعال‌سازی منجمد می‌شود (حتی پس از disable). پس CPU
   فقط در گذرِ بدون مانیتور (--cpu-only یا --cpu-only=1) معتبر است؛ در گذرِ
   مانیتور null. گذرِ CPU پس از گرم‌کردن شروع می‌شود تا گرم‌کردن در CPU حساب نشود. */
const CPU_ONLY = arg('cpu-only', '') !== '';

(async () => {
  /* چند مدرسه: چند Store مستقل در یک پروسه — چرخش رفت‌وبرگشت عادلانه */
  const fxs = [];
  for (let s = 0; s < SCHOOLS; s++) fxs.push(seed(s + 1));
  const stats = fxs.map(fx => instrument(fx.store));
  const rows0 = fxs.map(fx => rowCount(fx.store));
  const ctx = { device_id: 'dev-perf', ip: '127.0.0.1' };
  const lag = CPU_ONLY ? null : monitorEventLoopDelay({ resolution: 20 });
  if (lag) lag.enable();
  const rss0 = process.memoryUsage().rss;
  const times = [];
  let appliedTotal = 0;
  const perSchoolTimes = fxs.map(() => []);

  /* گرم‌کردن (اندازه‌گیری نمی‌شود) — cpu0 «بعد از» گرم‌کردن گرفته می‌شود */
  for (const [i, fx] of fxs.entries()) {
    const warm = sync.push(fx.store, fx.actor, { ops: makeBatch(fx, 99999, 'w' + process.pid + '-' + i) }, ctx);
    appliedTotal += warm.applied.length;
  }
  const cpu0 = process.cpuUsage();

  /* چرخش: هر دور، هر مدرسه یک بسته می‌فرستد — مانند تداخل واقعی چند مدرسه */
  for (let b = 0; b < BATCHES; b++) {
    await new Promise(r => setImmediate(r)); /* چرخش حلقه بین بسته‌ها برای نمونه‌گیری lag */
    for (const [i, fx] of fxs.entries()) {
      const ops = makeBatch(fx, b, process.pid + '-' + i);
      const t0 = performance.now();
      const out = sync.push(fx.store, fx.actor, { ops }, ctx);
      const t1 = performance.now();
      if (!out.ok) { console.error('push failed: ' + JSON.stringify(out).slice(0, 200)); process.exit(1); }
      appliedTotal += out.applied.length;
      times.push(t1 - t0);
      perSchoolTimes[i].push(t1 - t0);
    }
  }
  lag && lag.disable();
  const rss1 = process.memoryUsage().rss;
  const cpuD = CPU_ONLY ? process.cpuUsage(cpu0) : null;
  let cpuMs = cpuD ? (cpuD.user + cpuD.system) / 1000 : null;
  /* نگهبان بازبینی مستقل: اگر گذرِ CPU چیزی نسنجید، صادقانه صفر اعلان شود
     نه عدد گمراه‌کننده (یخ‌زدگی cpuUsage در برخی زمینه‌های Node دیده شده). */
  if (CPU_ONLY && !(cpuMs > 0)) {
    console.error('هشدار: ستون CPU سالم سنجیده نشد (cpuUsage=0) — این اجرا را برای سنجهٔ CPU معتبر نشمارید');
    cpuMs = null;
  }
  const wallMs = times.reduce((a, b) => a + b, 0);

  /* ── مسیر pull/304 (ردیف ۲۲۸) ──
     فاز ۱ (بی‌تغییر): قبل از هر pushِ تازه — مکان‌نمای جاری = server_time پاسخ
     کامل؛ ۲۰ فراخوانی پیاپی با هیچ تغییر بین‌شان ⇒ میان‌بُر باید گرفته شود.
     فاز ۲ (دارای تغییر): هر دور، یک push و سپس pull از مکان‌نمای پیش از تغییر. */
  const fxP = fxs[0];
  const actor = fxP.actor;
  const r1full = sync.pull(fxP.store, actor, { since: '1970-01-01T00:00:00.000Z' });
  const nochange = [];
  let etagStable = true;
  let lastEtag = null;
  for (let k = 0; k < 20; k++) {
    const t0 = performance.now();
    const r = sync.pull(fxP.store, actor, { since: r1full.server_time, since_id: 0, scope_version: r1full.scope.version });
    const t1 = performance.now();
    if (lastEtag != null && r.etag !== lastEtag) etagStable = false;
    lastEtag = r.etag;
    nochange.push(t1 - t0);
  }
  const changed = [];
  let curSince = r1full.server_time;
  for (let k = 0; k < 20; k++) {
    await new Promise(r2 => setImmediate(r2));
    const out = sync.push(fxP.store, fxP.actor, { ops: makeBatch(fxP, 50000 + k, 'p' + process.pid) }, ctx);
    const t2 = performance.now();
    const r = sync.pull(fxP.store, actor, { since: curSince, since_id: 0 });
    const t3 = performance.now();
    changed.push(t3 - t2);
    curSince = r.server_time;
  }

  const hist = (h) => h ? { p50: Math.round((h.mean / 1e6) * 10) / 10, p99: Math.round((h.percentile(99) / 1e6) * 10) / 10, max: Math.round((h.max / 1e6) * 10) / 10 } : null;
  const rowsWritten = fxs.map((fx, i) => rowCount(fx.store) - rows0[i]).reduce((a, b) => a + b, 0);
  const result = {
    label: LABEL, cpu_only: CPU_ONLY,
    batches: BATCHES, ops_per_batch: OPS_PER, schools: SCHOOLS, applied_total: appliedTotal,
    per_batch_ms: { p50: r1(pct(times, 50)), p95: r1(pct(times, 95)), p99: r1(pct(times, 99)), max: r1(Math.max(...times)), mean: r1(times.reduce((a, b) => a + b, 0) / times.length) },
    per_school_p50_ms: perSchoolTimes.map(t => r1(pct(t, 50))),
    event_loop_lag_ms: hist(lag),
    cpu_ms_total: cpuMs == null ? null : Math.round(cpuMs * 10) / 10, cpu_ms_per_batch: cpuMs == null ? null : Math.round(cpuMs / times.length * 10) / 10,
    row_writes_total: rowsWritten,
    explicit_commits: stats.reduce((a, s) => a + s.commits, 0),
    pull_no_change_ms: { p50: r1(pct(nochange, 50)), p95: r1(pct(nochange, 95)), etag_stable: etagStable },
    pull_changed_ms: { p50: r1(pct(changed, 50)) },
    rss_mb: { before: Math.round(rss0 / 1048576 * 10) / 10, after: Math.round(rss1 / 1048576 * 10) / 10 },
    node: process.versions.node,
  };
  console.log('=== خلاصهٔ بنچمارک push/pull (' + LABEL + (CPU_ONLY ? ' · گذر CPU' : '') + ') ===');
  console.log('بسته‌ها: ' + BATCHES + ' × ' + OPS_PER + ' عملیات × ' + SCHOOLS + ' مدرسه · ثبت‌شده: ' + appliedTotal + ' · ردیف‌نوشته: ' + rowsWritten);
  console.log('زمان هر بسته (ms): p50=' + result.per_batch_ms.p50 + ' p95=' + result.per_batch_ms.p95 + ' p99=' + result.per_batch_ms.p99 + ' max=' + result.per_batch_ms.max);
  console.log('p50 هر مدرسه: ' + result.per_school_p50_ms.join(' / '));
  if (result.event_loop_lag_ms) console.log('event-loop lag (ms): p50=' + result.event_loop_lag_ms.p50 + ' p99=' + result.event_loop_lag_ms.p99 + ' max=' + result.event_loop_lag_ms.max);
  if (result.cpu_ms_total != null) console.log('CPU: ' + result.cpu_ms_total + 'ms کل · ' + result.cpu_ms_per_batch + 'ms/بسته');
  console.log('COMMIT صریح: ' + result.explicit_commits);
  console.log('pull بی‌تغییر (میان‌بُر): p50=' + result.pull_no_change_ms.p50 + 'ms p95=' + result.pull_no_change_ms.p95 + 'ms · ETag پایدار: ' + result.pull_no_change_ms.etag_stable);
  console.log('pull دارای تغییر: p50=' + result.pull_changed_ms.p50 + 'ms');
  console.log('RSS (MB): ' + result.rss_mb.before + ' → ' + result.rss_mb.after);
  console.log('PERF-PUSH-RESULT ' + JSON.stringify(result));
  for (const fx of fxs) { try { fx.store.close(); } catch (e) { /* */ } try { fs.rmSync(fx.dir, { recursive: true, force: true }); } catch (e) { /* tmp */ } }
})();
