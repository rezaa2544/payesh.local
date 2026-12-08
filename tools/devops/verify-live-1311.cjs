#!/usr/bin/env node
'use strict';
/* راستی‌آزمایی زندهٔ کانال‌ها — نسخه/بیلد/کامیت هر مانیفست + بازخوانی checksum */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const dir = process.argv[2];
const expectCommit = process.argv[3];
const files = ['app-update.json', 'owner-update.json', 'app32-update.json', 'owner32-update.json',
  'school-native-status.json', 'owner-native-status.json', 'win32-status.json', 'manifest.json'];
let bad = 0;
for (const f of files) {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) { console.log('MISSING ' + f); bad++; continue; }
  let j; try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { console.log('BADJSON ' + f); bad++; continue; }
  if (f === 'manifest.json') {
    /* مانیفست دادهٔ سرویس: schema فایل‌محور است؛ نسخه + خوانده‌شدن checksum در گام بعد */
    const ok = j.version === '1.3.11';
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} ${f}: version=${j.version} files=${(j.files || []).length}`);
    continue;
  }
  const commit = j.commit || j.build_commit || j.source_commit || '-';
  const ok = (j.version === '1.3.11') && String(commit).startsWith(expectCommit.slice(0, 8));
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${f}: version=${j.version} build=${j.build ?? j.build_number ?? '-'} commit=${String(commit).slice(0, 12)}`);
}
/* بازخوانی SHA256SUMS کانال continuous (اصلاح §۴) — manifest.json و payesh-cloud.zip */
const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n').map(l => l.trim().split(/\s{2,}/));
if (sums.length !== 2 || !sums.some(s => s[1] === 'manifest.json') || !sums.some(s => s[1] === 'payesh-cloud.zip')) {
  console.log('BAD SHA256SUMS: ' + JSON.stringify(sums)); bad++;
} else {
  for (const [h, name] of sums) {
    const a = gh_download_hash(name);
    const ok = a === h;
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} live ${name}: ${String(a).slice(0, 16)} vs sums ${String(h).slice(0, 16)}`);
  }
}
function gh_download_hash(name) {
  execFileSync('gh', ['release', 'download', 'continuous', '--pattern', name, '--dir', dir, '--clobber'], { stdio: 'ignore' });
  const tmp = path.join(dir, name);
  const h = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
  fs.rmSync(tmp, { force: true });
  return h;
}
console.log(bad ? 'LIVE-VERIFY-FAIL ' + bad : 'LIVE-VERIFY-OK');
process.exit(bad ? 1 : 0);
