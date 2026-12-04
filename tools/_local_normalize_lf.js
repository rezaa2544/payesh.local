// ابزار محلی: نرمال‌کردن فایل‌های ردیابی‌شدهٔ git که در checkout ویندوزی CRLF شده‌اند به LF
// (آرشیو git برای همه‌شان i/lf است؛ این تغییر فقط hygiene محلی است و git diff را تغییر نمی‌دهد)
const { execSync } = require('child_process');
const fs = require('fs');
const out = execSync('git ls-files --eol', { maxBuffer: 1e8 }).toString();
let n = 0, skip = 0;
for (const line of out.split(/\r?\n/)) {
  const m = /^(i\/\S+)\s+(w\/\S+)\s+(attr\/\S*)\s+(.*)$/.exec(line);
  if (!m) continue;
  const [, ieol, weol, , fileRaw] = m;
  const file = fileRaw.replace(/^\t/, '').replace(/^"|"$/g, '');
  if (!fs.existsSync(file)) { skip++; continue; }
  if (ieol === 'i/lf' && weol === 'w/crlf') {
    const t = fs.readFileSync(file, 'utf8');
    const fixed = t.replace(/\r\n/g, '\n');
    if (fixed !== t) { fs.writeFileSync(file, fixed); n++; }
  }
}
console.log('normalized to LF:', n, 'files | skipped:', skip);
