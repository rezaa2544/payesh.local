'use strict';
// آزمون محلی محاسبهٔ پوشش؛ فقط از دادهٔ ساختگی و SQLite حافظه‌ای استفاده می‌کند.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

(async () => {
  const source = fs.readFileSync(path.join(__dirname, '../services/monitor-service/worker.js'));
  const { FleetStore2 } = await import('data:text/javascript;base64,' + source.toString('base64'));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE samples(school_id TEXT, minute INTEGER, PRIMARY KEY(school_id,minute))');
  const store = Object.create(FleetStore2.prototype);
  store.sql = { exec(sql, ...params) { return { toArray: () => db.prepare(sql).all(...params) }; } };
  const nowMinute = 100000;
  const now = nowMinute * 60000;
  const hour = 3600000;
  const insert = db.prepare('INSERT INTO samples VALUES (?,?)');
  function clear() { db.exec('DELETE FROM samples'); }
  function add(ago, id = 'school-a') { insert.run(id, nowMinute - ago); }
  let n = 0;
  function check(name, expected, ms = hour) {
    assert.equal(store._uptimePct('school-a', ms, now), expected, name);
    n++;
    console.log('PASS ' + name);
  }
  check('بدون نمونه', 0);
  add(0); check('عدم اعتباردهی به آینده', 0);
  clear(); add(6); check('یک بازهٔ شش‌دقیقه‌ای', 10);
  clear(); for (let i = 12; i >= 3; i--) add(i); check('حذف هم‌پوشانی ضربان‌های پیاپی', 20);
  clear(); add(64); check('برش در مرز آغاز بازه', 3.3);
  clear(); add(61); add(2); check('برش هر دو مرز بازه', 11.7);
  clear(); for (let i = 60; i >= 5; i -= 5) add(i); check('پوشش کامل با ضربان منظم', 100);
  clear(); add(-1); check('حذف نمونهٔ آینده', 0);
  clear(); add(6, 'other'); check('جداسازی مدرسه', 0);
  // Compare SQL aggregation against an independent interval-union oracle.
  let seed = 712367;
  const rand = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
  for (let trial = 0; trial < 150; trial++) {
    clear();
    const offsets = new Set();
    for (let i = 0, count = rand(100); i < count; i++) offsets.add(rand(100) - 15);
    for (const ago of offsets) add(ago);
    const w = 1 + rand(90 * 60000);
    const current = now - rand(60000);
    const start = current - w;
    let until = start, total = 0;
    for (const t of [...offsets].map(ago => (nowMinute - ago) * 60000).sort((a, b) => a - b)) {
      const end = Math.min(current, t + 360000);
      const begin = Math.max(start, until, t);
      if (end > begin) total += end - begin;
      until = Math.max(until, end);
    }
    assert.equal(store._uptimePct('school-a', w, current), Math.min(100, Math.round(total / w * 1000) / 10), 'random trial ' + trial);
  }
  console.log('PASS مقایسهٔ ۱۵۰ حالت تصادفی با اجتماع بازه‌ها');
  db.close();
  console.log('TOTAL ' + n + '/9 + 150 randomized');
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
