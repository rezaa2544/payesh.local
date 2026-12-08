#!/usr/bin/env node
'use strict';
/* تولید پروندهٔ شواهد خام پایلوت — فقط اجرای آزمون‌های ترکیبی و نوشتن خروجی خام */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..', '..');
const RUNS = [
  ['آزمون صف پایلوت + قفل اجاره‌ای', 'tests/outbox-pilot.js'],
  ['آزمون هزینهٔ صندوقچه (۲۱۲)', 'tests/outbox-batch-212.js'],
  ['اقتصاد ردیف ۱۹۸', 'tests/storage-198.js'],
  ['سازگاری outbox-40', 'tests/outbox-40.js'],
  ['آشوب ۴۷', 'tests/chaos-47.js'],
  ['تطبیق outbox-71', 'tests/conformance-outbox-71.js'],
  ['حسابرسی عملکرد ۲۳۰', 'tests/performance-audit-230.cjs'],
  ['آینهٔ پذیرفته ۲۳۳', 'tests/mirror-accepted-233.cjs'],
  ['ایمنی data-service-sums', 'tests/devops/data-service-sums.test.mjs'],
];

function runOne(rel) {
  try {
    const out = execFileSync(process.execPath,
      ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, rel)],
      { cwd: ROOT, encoding: 'utf8', timeout: 10 * 60_000, env: Object.assign({}, process.env) });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status == null ? 1 : e.status, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

const now = new Date().toISOString();
const lines = [];
lines.push('=== پایلوت پایش‌لوکال — شواهد خام صف/رسید/قفل (تولید: ' + now + ') ===');
lines.push('SHA: ' + execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
lines.push('شاخه: ' + execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
lines.push('Node: ' + process.version + ' — OS: ' + os.type() + ' ' + os.release());
lines.push('');
for (const [name, rel] of RUNS) {
  const r = runOne(rel);
  lines.push('──────────────────────────────────────────────────');
  lines.push('[' + name + '] فرمان: node --experimental-sqlite ' + rel);
  lines.push('کد خروج: ' + r.code);
  lines.push('خروجی خام:');
  lines.push(r.out.trim());
  lines.push('');
}
const text = lines.join('\r\n');
const dest = path.join(ROOT, 'docs', 'cloud', 'reports', 'evidence', 'pilot-outbox-lease-evidence.txt');
fs.writeFileSync(dest, text, 'utf8');
const sha = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
console.log('WROTE ' + dest);
console.log('SHA256 ' + sha);
console.log('bytes ' + Buffer.byteLength(fs.readFileSync(dest)));
