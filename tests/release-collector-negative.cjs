#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   آزمون منفی کلکتور شواهد زنده (دستور مالک ۲۰۲۶-۱۲-۰۸ §۴)
   هر سناریو باید exit غیرصفر بدهد (کلکتور در شکست، «موفق» ظاهر نشود):
   ۴۰۴، JSON خراب، کانال اشتباه، SHA کوتاه/نادرست، build ناهمخوان،
   checksum ناسازگار، شکست شبکه؛ و یک کنترل مثبت (همه سبز ⇒ exit 0).
   اجرا: node tests/release-collector-negative.cjs
   ═══════════════════════════════════════════════════════════════════ */
const assert = require('node:assert');
const { createCollector } = require('../tools/devops/collect-release-evidence.cjs');

let total = 0; const fails = [];
async function check(name, fn) {
  total++;
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { fails.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.message) || e).split('\n').slice(0, 3).join(' | ')); }
}

const GOOD_SHA = 'a'.repeat(40);
const manifest = (over = {}) => JSON.stringify(Object.assign({ version: '1.3.11', commit: GOOD_SHA, build: 10500 }, over));

/* صندوقچهٔ فیک: URL→پاسخ (status/text یا throw). hash فیک برای blob ها ثابت. */
const BLOB = 'B'.repeat(2048);
const BLOB_HEX = require('node:crypto').createHash('sha256').update(BLOB).digest('hex');

function makeFake(table) {
  return async (url) => {
    const row = table[url];
    if (row === undefined) return { status: 404, arrayBuffer: () => Promise.resolve(Buffer.alloc(0)) };
    if (row instanceof Error) return Promise.reject(row);
    const buf = Buffer.from(row.text != null ? row.text : row, 'utf8');
    return { status: row.status || 200, arrayBuffer: () => Promise.resolve(buf), text: () => Promise.resolve(buf.toString('utf8')) };
  };
}

function baseTable(over = {}) {
  const filesManifest = JSON.stringify({ version: '1.3.11', files: [{ path: 'client/app.js', sha256: require('node:crypto').createHash('sha256').update('x').digest('hex'), size: 1 }] });
  const t = {
    'https://github.com/r/x/releases/download/native-continuous/app-update.json': manifest(),
    'https://github.com/r/x/releases/download/native-continuous/payesh-native.apk': BLOB,
    'https://github.com/r/x/releases/download/native-continuous/school-native-status.json': manifest(),
    'https://github.com/r/x/releases/download/owner-continuous/owner-update.json': manifest(),
    'https://github.com/r/x/releases/download/owner-continuous/payesh-owner.apk': BLOB,
    'https://github.com/r/x/releases/download/owner-continuous/owner-native-status.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/app32-update.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/owner32-update.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/win32-status.json': manifest(),
    'https://github.com/r/x/releases/download/continuous/manifest.json': filesManifest,
    'https://github.com/r/x/releases/download/continuous/payesh-cloud.zip': BLOB,
    'https://github.com/r/x/releases/download/continuous/SHA256SUMS': BLOB_HEX + '  payesh-cloud.zip\n' + require('node:crypto').createHash('sha256').update(filesManifest).digest('hex') + '  manifest.json',
    'https://app.payeshschool.ir/version.json': manifest(),
    'https://app.payeshschool.ir/download/web-app-status.json': manifest(),
  };
  return Object.assign(t, over);
}

const run = async (table, sha) => {
  const c = createCollector({ fetchImpl: makeFake(table), nowIso: () => '2026-12-08T00:00:00Z' });
  return c.collect({ sha: sha || GOOD_SHA, repo: 'r/x', expect: { version: '1.3.11', buildMin: 10000 } });
};

(async () => {
  await check('NEG-01 کنترل مثبت: همه درست ⇒ exit 0 (ok:true) — آزمون منفی بدون کنترل مثبت معنا ندارد', async () => {
    const r = await run(baseTable());
    assert.strictEqual(r.ok, true, r.lines.filter(l => l.startsWith('FAIL')).join('\n'));
  });

  await check('NEG-02 مانیفست ۴۰۴ در یک کانال ⇒ ok:false (exit غیرصفر در CLI)', async () => {
    const t = baseTable(); delete t['https://github.com/r/x/releases/download/owner-continuous/owner-update.json'];
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('HTTP 404')), r.lines.join('\n'));
  });

  await check('NEG-03 JSON خراب ⇒ ok:false', async () => {
    const r = await run(baseTable({ 'https://app.payeshschool.ir/version.json': '{نسخه خراب' }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('JSON نامعتبر')), r.lines.join('\n'));
  });

  await check('NEG-04 کانال اشتباه (مانیفست بومی در tag دادهٔ سرور گذاشته شده) ⇒ ناپدیدشدن از کانال بومی ⇒ ۴۰۴ ⇒ fail', async () => {
    const t = baseTable();
    t['https://github.com/r/x/releases/download/continuous/app-update.json'] = manifest(); // اشتباهِ کانال
    delete t['https://github.com/r/x/releases/download/native-continuous/app-update.json'];
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('native-continuous') && l.includes('HTTP 404')), r.lines.join('\n'));
  });

  await check('NEG-05 SHA کوتاه به‌تنهایی ⇒ fail (احراز هویتِ انتشار با SHA کامل)', async () => {
    const r = await run(baseTable(), 'a'.repeat(8));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('۴۰ کاراکتری')), r.lines.join('\n'));
  });

  await check('NEG-06 commit نادرست (پرواز متفاوت) ⇒ fail', async () => {
    const r = await run(baseTable({ 'https://app.payeshschool.ir/version.json': manifest({ commit: 'b'.repeat(40) }) }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('≠ SHA مبنا')), r.lines.join('\n'));
  });

  await check('NEG-07 build ناهمخوان (کمتر از حداقل) ⇒ fail', async () => {
    const r = await run(baseTable({ 'https://github.com/r/x/releases/download/native-continuous/app-update.json': manifest({ build: 999 }) }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('build=')), r.lines.join('\n'));
  });

  await check('NEG-08 checksum ناسازگار (hash زنده ≠ SHA256SUMS) ⇒ fail', async () => {
    const fakeHash = require('node:crypto').createHash('sha256').update('چیز دیگر').digest('hex');
    const r = await run(baseTable({ 'https://github.com/r/x/releases/download/continuous/SHA256SUMS': fakeHash + '  payesh-cloud.zip\n' + require('node:crypto').createHash('sha256').update(manifest()).digest('hex') + '  manifest.json' }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('MISMATCH')), r.lines.join('\n'));
  });

  await check('NEG-09 شکست شبکه (پاسخ ردشده) ⇒ fail — بدون توهم موفقیت', async () => {
    const r = await run(baseTable({ 'https://app.payeshschool.ir/version.json': new Error('شبکه قطع') }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('شبکه')), r.lines.join('\n'));
  });

  await check('NEG-10 SHA256SUMS به فایل غایب اشاره می‌کند ⇒ fail', async () => {
    const t = baseTable();
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = BLOB_HEX + '  payesh-cloud.zip\n' + BLOB_HEX + '  ghost-file.zip';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('ghost-file.zip')), r.lines.join('\n'));
  });

  console.log(fails.length ? 'COLLECTOR-NEG-FAIL total=' + total + ' fail=' + fails.length + ' (' + fails.join(' | ') + ')' : 'COLLECTOR-NEG-OK total=' + total + ' fail=0');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log('COLLECTOR-NEG-FATAL — ' + ((e && e.stack) || e)); process.exit(2); });
