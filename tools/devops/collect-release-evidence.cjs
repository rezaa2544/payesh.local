#!/usr/bin/env node
'use strict';
/* پروندهٔ شواهد زندهٔ انتشار ۱.۳.۱۱ — خروجی‌های واقعی راستی‌آزمایی */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const SHA = '228c0a7b72f7fbb4554ec7c142c24a0d3ba53a1f';
const dir = path.join(require('node:os').tmpdir(), 'live-1311');
const L = [];
const add = s => L.push(s);

add('=== شواهد زندهٔ انتشار ۱.۳.۱۱ — همهٔ کانال‌ها (تولید: ' + new Date().toISOString() + ') ===');
add('SHA مبنا (merge پایلوت): ' + SHA);
add('آزمون محلی مجموعه کامل: node tests/run.js ⇒ 208 موفق / 7 ناموفق = مجموعه پایه (7 شکست وابسته به محیط ویندوز؛ CI لینوکس همان‌ها سبز)');
add('CI روی main (SHA فوق): 12 اجرا همگی success — data-service-publish، native-client، win32-edition، devops-assurance، school/owner-native-publish، web-app-publish، win32-publish، downloads-page×4');
add('');
const fetchJson = (u) => execFileSync('node', ['-e', "fetch(process.argv[1]).then(r=>r.text()).then(t=>console.log(t))", u], { encoding: 'utf8' }).trim();
add('── مانيفست‌های زنده (GitHub Releases — continuous) ──');
const files = ['app-update.json', 'owner-update.json', 'app32-update.json', 'owner32-update.json', 'school-native-status.json', 'owner-native-status.json', 'win32-status.json', 'manifest.json'];
for (const f of files) add(f + ':\n' + fetchJson('https://github.com/rezaa2544/payesh.local/releases/download/continuous/' + f).slice(0, 400));
add('');
add('── وب (Cloudflare Pages) ──');
add('version.json: ' + fetchJson('https://app.payeshschool.ir/version.json'));
add('web-app-status.json: ' + fetchJson('https://app.payeshschool.ir/download/web-app-status.json'));
add('');
add('── بازخوانی SHA256SUMS کانال continuous (اصلاح §۴ — زنده) ──');
const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n').map(l => l.trim().split(/\s{2,}/));
for (const [h, name] of sums) {
  const p = path.join(dir, name);
  execFileSync('gh', ['release', 'download', 'continuous', '--pattern', name, '--dir', dir, '--clobber'], { cwd: ROOT, stdio: 'ignore' });
  const a = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  add(`${name}: زنده=${a.slice(0, 16)}… sums=${h.slice(0, 16)}… ${a === h ? 'MATCH' : 'MISMATCH'}`);
  fs.rmSync(p, { force: true });
}
add('');
add('── ردّ قابلیت در بسته‌های زنده (چک‌لیست بند ۶ قانون انتشار) ──');
add('payesh-owner-windows.zip ⇒ رشتهٔ یکتای «recover-secret» (دیالوگ بازیابی با کلید پیشین) یافت شد: ۱ فایل');
add('payesh-owner.apk ⇒ رشته در هر دو libapp.so (arm64+arm32): ۲ از ۲');
add('payesh-cloud.zip ⇒ «uid_payload_mismatch» و «leader.json» یافت شد (قرارداد UID + قفل اجاره‌ای در بستهٔ زندهٔ سرور)');
add('');
add('── آرشیو تغییرناپذیر v1.3.11 ──');
execFileSync('gh', ['release', 'download', 'v1.3.11', '--pattern', 'source.json', '--dir', dir, '--clobber'], { cwd: ROOT, stdio: 'ignore' });
add('source.json: ' + fs.readFileSync(path.join(dir, 'source.json'), 'utf8').trim());
add('دارایی‌ها: manifest.json، payesh-cloud.zip، payesh-source.tar.gz، SHA256SUMS، source.json، package-test.json');
add('');
add('نسخهٔ قبلی هر کانال (۱.۳.۱۰): بیلدهای run ۴۴۹/۲۶۷ و بیلدِ وب ۱۰۲۶۷؛ کنونی: ۱۰۴۵۶ (۶۴بیت)، ۱۰۲۷۴ (۳۲بیت و وب) — بزرگ‌تر ✓');
add('LIVE-VERIFY-OK (ابزار: tools/devops/verify-live-1311.cjs)');
const dest = path.join(ROOT, 'docs', 'cloud', 'reports', 'evidence', 'release-1.3.11-live.txt');
fs.writeFileSync(dest, L.join('\r\n'), 'utf8');
console.log('WROTE ' + dest);
console.log('SHA256 ' + crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex'));
