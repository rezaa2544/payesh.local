#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   ابزار بنچمارک مسیر push (سنجش، نه آزمون قبول/رد) — پیوست دوم گزارش عملکرد

   هدف: جدول «قبل/بعد» با همان fixture و همان منابع برای دروازه‌های پذیرش:
     · p50/p95/p99 زمان هر بستهٔ push (فراخوانی مستقیم sync.push — بدون HTTP/TLS
       تا هزینهٔ شبکه با هزینهٔ سرور مخلوط نشود؛ همان روش اندازه‌گیری قبلی)
     · event-loop lag (perf_hooks.monitorEventLoopDelay در پنجرهٔ اندازه‌گیری)
     · تعداد گزاره‌های نوشتن (INSERT/UPDATE/DELETE) و تعداد COMMIT صریح
       (قبل از تراکنش: هر نوشتن یک commit ضمنی است؛ تعداد گزاره‌ها همان سقف
       commitهای ضمنی است. بعد از تراکنش: COMMIT صریح شمرده می‌شود.)
     · RSS پیش/پس از اجرا

   fixture: مدرسهٔ آزمون با کلاس‌ها/دانش‌آموزان/دبیر؛ بسته‌ها مخلوط از
   «ساخت حضور/نمرهٔ تازه» و «ویرایش رکورد موجود» — همان توزیع در همهٔ اجراها
   (seed ثابت). فضای uid تازه در هر اجرا (قید دروازهٔ پذیرش).

   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning tools/perf-push-bench.mjs
         [--batches=40] [--ops=30] [--label=before]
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
const LABEL = String(arg('label', 'run'));

/* ── شمارنده‌ها: گزاره‌های نوشتن + COMMIT صریح ────────────────────────── */
function instrument(store) {
  const wr = /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i;
  const stats = { writes: 0, commits: 0 };
  const origPrepare = store.db.prepare.bind(store.db);
  store.db.prepare = (sql) => {
    const st = origPrepare(sql);
    if (wr.test(String(sql))) {
      const origRun = st.run.bind(st);
      st.run = (...a) => { stats.writes++; return origRun(...a); };
    }
    return st;
  };
  const origExec = store.db.exec.bind(store.db);
  store.db.exec = (sql) => {
    if (/^\s*COMMIT\s*;?\s*$/i.test(String(sql))) stats.commits++;
    return origExec(sql);
  };
  return stats;
}

/* ── fixture ─────────────────────────────────────────────────────────── */
function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-push-'));
  const store = openStore(path.join(dir, 'db.sqlite'));
  store.insert('schools', { name: 'مدرسهٔ بنچمارک', level: 'متوسطه دوم' }, { id: 1 });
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
function makeBatch(fx, seqNo) {
  const ops = [];
  for (let i = 0; i < OPS_PER; i++) {
    const j = (seqNo * OPS_PER + i);
    const cls = fx.classes[j % fx.classes.length];
    const stu = fx.students[j % fx.students.length];
    if (j % 5 < 3) {
      ops.push({
        uid: 'perf-' + process.pid + '-' + seqNo + '-' + i,
        collection: 'attendance', type: 'put',
        data: { class_id: cls, student_id: stu, date: '2026-12-05', status: j % 2 ? 'present' : 'absent' },
      });
    } else {
      const id = fx.att[(j * 7) % fx.att.length];
      ops.push({
        uid: 'perf-' + process.pid + '-' + seqNo + '-' + i,
        collection: 'attendance', type: 'put', id, base_version: fx.store.get('attendance', id)._version,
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

(async () => {
  const fx = seed();
  const stats = instrument(fx.store);
  const ctx = { device_id: 'dev-perf', ip: '127.0.0.1' };
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const rss0 = process.memoryUsage().rss;
  const times = [];
  let appliedTotal = 0;

  /* گرم‌کردن (اندازه‌گیری نمی‌شود) */
  const warm = sync.push(fx.store, fx.actor, { ops: makeBatch(fx, 99999) }, ctx);
  appliedTotal += warm.applied.length;

  for (let b = 0; b < BATCHES; b++) {
    /* اجازهٔ چرخش حلقه بین بسته‌ها — درخواست واقعی هم در نوبت جداگانهٔ حلقه می‌آید؛
       بدون این، histogram تأخیر حلقه هیچ نمونه‌ای نمی‌گیرد */
    await new Promise(r => setImmediate(r));
    const ops = makeBatch(fx, b);
    const t0 = performance.now();
    const out = sync.push(fx.store, fx.actor, { ops }, ctx);
    const t1 = performance.now();
    if (!out.ok) { console.error('push failed: ' + JSON.stringify(out).slice(0, 200)); process.exit(1); }
    appliedTotal += out.applied.length;
    times.push(t1 - t0);
  }
  lag.disable();
  const rss1 = process.memoryUsage().rss;

  const hist = (h) => ({ p50: r1(h.mean / 1e6), p99: r1(h.percentile(99) / 1e6), max: r1(h.max / 1e6) });
  const result = {
    label: LABEL,
    batches: BATCHES, ops_per_batch: OPS_PER, applied_total: appliedTotal,
    per_batch_ms: { p50: r1(pct(times, 50)), p95: r1(pct(times, 95)), p99: r1(pct(times, 99)), max: r1(Math.max(...times)), mean: r1(times.reduce((a, b) => a + b, 0) / times.length) },
    event_loop_lag_ms: hist(lag),
    write_statements: stats.writes, explicit_commits: stats.commits,
    writes_per_batch: Math.round(stats.writes / BATCHES),
    rss_mb: { before: r1(rss0 / 1048576), after: r1(rss1 / 1048576) },
    node: process.versions.node,
  };
  console.log('=== خلاصهٔ بنچمارک push (' + LABEL + ') ===');
  console.log('بسته‌ها: ' + BATCHES + ' × ' + OPS_PER + ' عملیات · ثبت‌شده: ' + appliedTotal);
  console.log('زمان هر بسته (ms): p50=' + result.per_batch_ms.p50 + ' p95=' + result.per_batch_ms.p95 + ' p99=' + result.per_batch_ms.p99 + ' max=' + result.per_batch_ms.max);
  console.log('event-loop lag (ms): p50=' + result.event_loop_lag_ms.p50 + ' p99=' + result.event_loop_lag_ms.p99 + ' max=' + result.event_loop_lag_ms.max);
  console.log('گزاره‌های نوشتن: ' + stats.writes + ' (~' + result.writes_per_batch + ' در بسته) · COMMIT صریح: ' + stats.commits);
  console.log('RSS (MB): ' + result.rss_mb.before + ' → ' + result.rss_mb.after);
  console.log('PERF-PUSH-RESULT ' + JSON.stringify(result));
  try { fs.rmSync(fx.dir, { recursive: true, force: true }); } catch (e) { /* tmp */ }
})();
