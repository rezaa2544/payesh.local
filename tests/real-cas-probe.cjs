/* پروب CAS روی صندوقچهٔ واقعی B2 — دستور مالک ۲۰۲۶-۱۲-۰۹ (بستن NOT RUN)
 *
 *  چرخهٔ کامل نوشتن شرطی روی کلید اختصاصیِ خودپاک‌ساز:
 *    payesh/_probe-cas-<8hex>.txt  (هرگز به دادهٔ اپ دست نمی‌زند)
 *  ۱) PUT با if-none-match:*  ⇒ باید ۲۰۰ (ایجاد) + ETag
 *  ۲) PUT دوباره با همان شرط ⇒ باید ۴۱۲ (فنس = هستهٔ P0-A روی سرویس واقعی)
 *  ۳) GET+ETag ⇒ ۲۰۰؛ PUT با if-match=<etag> ⇒ ۲۰۰؛ با etag غلط ⇒ ۴۱۲
 *  ۴) حذف ⇒ خواندن ۴۰۴؛ حذف دوباره ⇒ خطای بی‌شیء (پاک‌سازی)
 *  خروجی: هر مرحله = status واقعی HTTP؛ هر شکست = exit 1 (fail-closed).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const s3 = require('../client/lib/s3mini.js');

const ENV_FILE = 'C:/Users/R.M/.payesh-arvan/keys.env';
const CFG = {
  endpoint: 'https://s3.us-east-005.backblazeb2.com',
  region: 'us-east-005',
  bucket: 'payesh-bucket',
  prefix: 'payesh/',
  pathStyle: true,
};

function loadKeys() {
  const txt = fs.readFileSync(ENV_FILE, 'utf8');
  const get = (k) => { const m = txt.match(new RegExp('^' + k + '=(.*)$', 'm')); return m ? m[1].trim() : ''; };
  return { accessKey: get('PAYESH_S3_ACCESS_KEY'), secret: get('PAYESH_S3_SECRET_KEY') || get('PAYESH_S3_SECRET') };
}

(async () => {
  const keys = loadKeys();
  if (!keys.accessKey || !keys.secret) { console.log('CAS-PROBE-FAILED کلید در ' + ENV_FILE + ' نبود'); process.exit(2); }
  const cfg = s3.normalize(Object.assign({}, CFG, keys));
  const key = cfg.prefix + '_probe-cas-' + crypto.randomBytes(4).toString('hex') + '.txt';
  const steps = [];
  let ok = true;
  const step = (name, cond, detail) => {
    steps.push((cond ? 'ok   ' : 'FAIL ') + name + ' — ' + detail);
    if (!cond) ok = false;
  };
  try {
    /* ۱) ایجاد شرطی */
    const p1 = await s3.put(cfg, key, 'پروب CAS ۱.۳.۱۳ @ ' + new Date().toISOString(), { ifNoneMatch: '*' });
    step('PUT-if-none-match(ایجاد)', p1.status === 200 && !!p1.etag, 'status=' + p1.status + ' etag=' + (p1.etag || 'null').slice(0, 12) + '…');
    /* ۲) فنس: ایجاد دوباره باید ۴۱۲ بدهد */
    const p2 = await s3.put(cfg, key, 'دوباره', { ifNoneMatch: '*' });
    step('PUT-if-none-match(فنس)', p2.status === 412, 'status=' + p2.status);
    /* ۳) خواندن + CAS درست/غلط */
    const g = await s3.getWithMeta(cfg, key);
    step('GET+ETag', g.status === 200 && !!g.etag, 'status=' + g.status + ' etag=' + (g.etag || 'null').slice(0, 12) + '…');
    if (g.etag) {
      const p3 = await s3.put(cfg, key, 'نسخهٔ دوم', { ifMatch: g.etag });
      step('PUT-if-match(نسخهٔ درست)', p3.status === 200, 'status=' + p3.status);
      const p4 = await s3.put(cfg, key, 'باید رد شود', { ifMatch: '"deadbeefdeadbeef"' });
      step('PUT-if-match(etag غلط)', p4.status === 412, 'status=' + p4.status);
      const g2 = await s3.getWithMeta(cfg, key);
      step('محتوا پس از CAS', g2.status === 200 && /نسخهٔ دوم/.test(g2.text || ''), 'status=' + g2.status);
    }
  } catch (e) {
    step('استثنا', false, String(e && (e.message || e)).slice(0, 200));
  } finally {
    /* پاک‌سازی همیشه */
    try { await s3.remove(cfg, key); } catch (e) { /* بی‌اثر */ }
    try { const g3 = await s3.getWithMeta(cfg, key); step('حذف پاک‌سازی', g3.status === 404, 'status=' + g3.status); } catch (e) { step('حذف پاک‌سازی', false, String(e && e.message).slice(0, 120)); }
  }
  for (const s of steps) console.log(s);
  console.log(ok ? 'CAS-PROBE-OK واقعی B2: نوشتن شرطی (فنس) سالم است' : 'CAS-PROBE-FAILED');
  process.exit(ok ? 0 : 1);
})();
