#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   آزمون منفی کلکتور شواهد زنده (دستور مالک ۲۰۲۶-۱۲-۰۸ §۴ + P0-E دستور نهایی)
   هر سناریو باید ok:false بدهد (کلکتور در شکست، «موفق» ظاهر نشود):
   ۴۰۴، JSON خراب، کانال اشتباه، SHA کوتاه/نادرست، build ناهمخوان،
   checksum ناسازگار، شکست شبکه، فایل غایب در sums؛
   + P0-E: APK بدون hash درون‌کانالی، hash ناهم‌خوان APK، پوشش ناقص sums،
   سطر تکراری متناقض، سطر نامعتبر، نام خطرناک، CRC خراب درون ZIP،
   manifest درونی ≠ بیرونی؛ و یک کنترل مثبت (همه سبز ⇒ ok:true).
   اجرا: node tests/release-collector-negative.cjs
   ═══════════════════════════════════════════════════════════════════ */
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createCollector } = require('../tools/devops/collect-release-evidence.cjs');

let total = 0; const fails = [];
async function check(name, fn) {
  total++;
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { fails.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.message) || e).split('\n').slice(0, 3).join(' | ')); }
}

const GOOD_SHA = 'a'.repeat(40);
const sha1 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const manifest = (over = {}) => JSON.stringify(Object.assign({ version: '1.3.11', commit: GOOD_SHA, build: 10500 }, over));

/* صندوقچهٔ فیک: URL→پاسخ (status/text یا throw) */
const BLOB = 'B'.repeat(2048);
const BLOB_HEX = sha1(BLOB);
/* بسته‌های win32 برای کنترل‌های P1-3 (سطح ماژول تا در همهٔ چک‌ها در دسترس باشد) */
const ZIP32A = buildZip([['payesh_app.exe', 'A'.repeat(512)]]);
const ZIP32B = buildZip([['payesh_owner.exe', 'B'.repeat(512)]]);

function makeFake(table) {
  return async (url) => {
    const row = table[url];
    if (row === undefined) return { status: 404, arrayBuffer: () => Promise.resolve(Buffer.alloc(0)) };
    if (row instanceof Error) return Promise.reject(row);
    const buf = Buffer.isBuffer(row) ? row : Buffer.from(row.text != null ? row.text : row, 'utf8');
    return { status: row.status || 200, arrayBuffer: () => Promise.resolve(buf), text: () => Promise.resolve(buf.toString('utf8')), json: () => Promise.resolve(JSON.parse(buf.toString('utf8'))) };
  };
}

/* سازندهٔ ZIP واقعی (stored) — برای آزمون صحت درونی */
function buildZip(entries) {
  const locals = []; const centrals = []; let off = 0;
  for (const [name, data] of entries) {
    const nb = Buffer.from(name, 'utf8'); const db = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(require('../tools/devops/collect-release-evidence.cjs').crc32(db), 14);
    lh.writeUInt32LE(db.length, 18); lh.writeUInt32LE(db.length, 22);
    lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nb, db);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(require('../tools/devops/collect-release-evidence.cjs').crc32(db), 16);
    ch.writeUInt32LE(db.length, 20); ch.writeUInt32LE(db.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(off, 42);
    centrals.push(ch, nb);
    off += 30 + nb.length + db.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cd, eocd]);
}

function baseTable(over = {}) {
  const innerManifest = JSON.stringify({ version: '1.3.11', files: [{ path: 'client/app.js', sha256: sha1('x'), size: 1 }] });
  const zip = buildZip([['releases/manifest.json', innerManifest], ['client/app.js', 'x']]);
  const zipHex = sha1(zip);
  const nativeManifest = (h, size) => manifest({ android: Object.assign({ sha256: h }, size != null ? { size } : {}) });
  const filesManifestUrl = 'https://github.com/r/x/releases/download/continuous/manifest.json';
  const t = {
    'https://github.com/r/x/releases/download/native-continuous/app-update.json': nativeManifest(BLOB_HEX, BLOB.length),
    'https://github.com/r/x/releases/download/native-continuous/payesh-native.apk': BLOB,
    'https://github.com/r/x/releases/download/native-continuous/school-native-status.json': manifest(),
    'https://github.com/r/x/releases/download/owner-continuous/owner-update.json': nativeManifest(BLOB_HEX, BLOB.length),
    'https://github.com/r/x/releases/download/owner-continuous/payesh-owner.apk': BLOB,
    'https://github.com/r/x/releases/download/owner-continuous/owner-native-status.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/app32-update.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/owner32-update.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/payesh-native32-setup.exe': 'N'.repeat(2048),
    'https://github.com/r/x/releases/download/win32-continuous/payesh-native32-windows.zip': ZIP32A,
    'https://github.com/r/x/releases/download/win32-continuous/payesh-owner32-setup.exe': 'O'.repeat(2048),
    'https://github.com/r/x/releases/download/win32-continuous/payesh-owner32-windows.zip': ZIP32B,
    'https://github.com/r/x/releases/download/win32-continuous/win32-status.json': manifest(),
    'https://github.com/r/x/releases/download/win32-continuous/SHA256SUMS': [
      [manifest(), 'app32-update.json'], [manifest(), 'owner32-update.json'],
      ['N'.repeat(2048), 'payesh-native32-setup.exe'], [ZIP32A, 'payesh-native32-windows.zip'],
      ['O'.repeat(2048), 'payesh-owner32-setup.exe'], [ZIP32B, 'payesh-owner32-windows.zip'],
      [manifest(), 'win32-status.json'],
    ].map(([b, n]) => sha1(Buffer.isBuffer(b) ? b : Buffer.from(b, 'utf8')) + '  ' + n).join('\n') + '\n',
    'https://github.com/r/x/releases/download/school-server-continuous/payesh-data-service-setup.exe': 'S'.repeat(2048),
    'https://github.com/r/x/releases/download/school-server-continuous/SHA256SUMS': sha1(Buffer.from('S'.repeat(2048))) + '  payesh-data-service-setup.exe\n',
    [filesManifestUrl]: innerManifest,
    'https://github.com/r/x/releases/download/continuous/payesh-cloud.zip': zip,
    'https://github.com/r/x/releases/download/continuous/SHA256SUMS': zipHex + '  payesh-cloud.zip\n' + sha1(innerManifest) + '  manifest.json',
    'https://app.payeshschool.ir/version.json': manifest(),
    'https://app.payeshschool.ir/download/web-app-status.json': manifest(),
    'https://api.github.com/repos/r/x/releases/tags/v1.3.11': JSON.stringify({ prerelease: true, draft: false, target_commitish: GOOD_SHA, assets: [{ name: 'a' }, { name: 'b' }] }),
  };
  return Object.assign(t, over);
}

const run = async (table, sha, expect, fetchImpl) => {
  const c = createCollector({ fetchImpl: fetchImpl || makeFake(table), nowIso: () => '2026-12-08T00:00:00Z' });
  return c.collect({ sha: sha || GOOD_SHA, repo: 'r/x', expect: expect || { version: '1.3.11', buildMin: 10000 } });
};

(async () => {
  await check('NEG-01 کنترل مثبت: همه درست (با hash درون‌کانالی و zip سالم و پوشش کامل sums) ⇒ ok:true', async () => {
    const r = await run(baseTable());
    assert.strictEqual(r.ok, true, r.lines.filter(l => l.startsWith('FAIL')).join('\n'));
  });

  await check('NEG-02 مانیفست ۴۰۴ در یک کانال ⇒ ok:false', async () => {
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

  await check('NEG-04 کانال اشتباه ⇒ ۴۰۴ در کانال بومی ⇒ fail', async () => {
    const t = baseTable();
    t['https://github.com/r/x/releases/download/continuous/app-update.json'] = manifest();
    delete t['https://github.com/r/x/releases/download/native-continuous/app-update.json'];
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('native-continuous') && l.includes('HTTP 404')), r.lines.join('\n'));
  });

  await check('NEG-05 SHA کوتاه ⇒ fail', async () => {
    const r = await run(baseTable(), 'a'.repeat(8));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('۴۰ کاراکتری')), r.lines.join('\n'));
  });

  await check('NEG-06 commit نادرست ⇒ fail', async () => {
    const r = await run(baseTable({ 'https://app.payeshschool.ir/version.json': manifest({ commit: 'b'.repeat(40) }) }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('≠ SHA مبنا')), r.lines.join('\n'));
  });

  await check('NEG-07 build ناهمخوان ⇒ fail', async () => {
    const r = await run(baseTable({ 'https://github.com/r/x/releases/download/native-continuous/app-update.json': manifest({ build: 999, android: { sha256: BLOB_HEX, size: BLOB.length } }) }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('build=')), r.lines.join('\n'));
  });

  await check('NEG-08 checksum ناسازگار در sums ⇒ fail (MISMATCH)', async () => {
    const fakeHash = sha1('چیز دیگر');
    const t = baseTable({ 'https://github.com/r/x/releases/download/continuous/SHA256SUMS': fakeHash + '  payesh-cloud.zip\n' + sha1(manifest({ version: '1.3.11', files: [{ path: 'client/app.js', sha256: sha1('x'), size: 1 }] })) + '  manifest.json' });
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('MISMATCH')), r.lines.join('\n'));
  });

  await check('NEG-09 شکست شبکه ⇒ fail — بدون توهم موفقیت', async () => {
    const r = await run(baseTable({ 'https://app.payeshschool.ir/version.json': new Error('شبکه قطع') }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('شبکه')), r.lines.join('\n'));
  });

  await check('NEG-10 sums به فایل غایب اشاره می‌کند ⇒ fail', async () => {
    const t = baseTable();
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = BLOB_HEX + '  payesh-cloud.zip\n' + BLOB_HEX + '  ghost-file.zip';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('ghost-file.zip')), r.lines.join('\n'));
  });

  /* ── P0-E: سناریوهای موفقیت‌ساختگی که پروب مالک بازتولید کرد ── */
  await check('NEG-11 (P0-E) APK عوض شده و hash درون‌کانالی کهنه ⇒ fail — همان سناریوی پروب مالک', async () => {
    const t = baseTable({ 'https://github.com/r/x/releases/download/native-continuous/payesh-native.apk': 'C'.repeat(2048) });
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('درون‌کانالی') && l.includes('MISMATCH')), r.lines.join('\n'));
  });

  await check('NEG-12 (P0-E) APK بدون هیچ حسابرس هش در کانال (manifest بی android) ⇒ fail — نه «hash بررسی شد»', async () => {
    const t = baseTable({ 'https://github.com/r/x/releases/download/native-continuous/app-update.json': manifest() });
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('هیچ حسابرسِ هشی')), r.lines.join('\n'));
  });

  await check('NEG-13 (P0-E) حذف سطر manifest.json از sums ⇒ fail (پوشش ناقص) — همان سناریوی پروب مالک', async () => {
    const t = baseTable();
    const zip = t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'];
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('پوشش ناقص')), r.lines.join('\n'));
  });

  await check('NEG-14 (P0-E) سطر تکراری با hash متفاوت ⇒ fail', async () => {
    const t = baseTable();
    const zip = t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'];
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip\n' + sha1('x') + '  manifest.json\n' + sha1('y') + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('تکراری')), r.lines.join('\n'));
  });

  await check('NEG-15 (P0-E) سطر نامعتبر (hash ۶۳ کاراکتری) ⇒ fail', async () => {
    const t = baseTable();
    const zip = t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'];
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip\n' + sha1('x').slice(0, 63) + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('سطر نامعتبر')), r.lines.join('\n'));
  });

  await check('NEG-16 (P0-E) نام خطرناک (../) در sums ⇒ fail', async () => {
    const t = baseTable();
    const zip = t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'];
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip\n' + sha1('x') + '  ../evil.zip\n' + sha1('x') + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('خطرناک')), r.lines.join('\n'));
  });

  await check('NEG-17 (P0-E) بایتِ درون zip خراب (CRC mismatch) با sums سازگار ⇒ fail — محتوا خراب است', async () => {
    const t = baseTable();
    const zip = Buffer.from(t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip']);
    zip[zip.length - 60] ^= 0xFF; /* خراب‌کردن محتوای ورودی دوم (فیلر) */
    t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'] = zip;
    const innerManifest = t['https://github.com/r/x/releases/download/continuous/manifest.json'];
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip\n' + sha1(innerManifest) + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('صحت درونی')), r.lines.join('\n'));
  });

  await check('NEG-18 (P0-E) manifest درونی zip ≠ نسخهٔ بیرونی ⇒ fail (پیوستگی محتوا)', async () => {
    const t = baseTable();
    const zip = buildZip([['releases/manifest.json', '{"version":"1.3.10","files":[]}'], ['client/app.js', 'x']]);
    t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'] = zip;
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(zip) + '  payesh-cloud.zip\n' + sha1(t['https://github.com/r/x/releases/download/continuous/manifest.json']) + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('پیوستگی محتوا')), r.lines.join('\n'));
  });

  await check('NEG-19 (P0-E) APK ناهم‌خوان در کانال مالک هم fail (هر دو کانال باینری پوشیده‌اند)', async () => {
    const t = baseTable({ 'https://github.com/r/x/releases/download/owner-continuous/payesh-owner.apk': 'D'.repeat(2048) });
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('payesh-owner.apk') && l.includes('MISMATCH')), r.lines.join('\n'));
  });

  /* ── یافته‌های بازبینی مستقل (مدل دوم) ── */
  await check('NEG-20 (P1-3) سطر setup.exe از sums حذف شود ⇒ fail — باینری win32 دیگر بی‌ممیزی نیست', async () => {
    const t = baseTable();
    t['https://github.com/r/x/releases/download/win32-continuous/SHA256SUMS'] = [
      [manifest(), 'app32-update.json'], [manifest(), 'owner32-update.json'],
      [ZIP32A, 'payesh-native32-windows.zip'],
      ['O'.repeat(2048), 'payesh-owner32-setup.exe'], [ZIP32B, 'payesh-owner32-windows.zip'],
      [manifest(), 'win32-status.json'],
    ].map(([b, n]) => sha1(Buffer.isBuffer(b) ? b : Buffer.from(b, 'utf8')) + '  ' + n).join('\n') + '\n';
    const r = await run(t);
    assert.strictEqual(r.ok, false);
    assert.ok(r.lines.some(l => l.includes('payesh-native32-setup.exe') && l.includes('حسابرس نیست')), r.lines.join('\n'));
  });

  await check('NEG-21 (P2-5) ورودی هم‌نام تکراری در zip ⇒ inspectZip fail (duplicate_entry)', async () => {
    const { inspectZip } = require('../tools/devops/collect-release-evidence.cjs');
    const dup = buildZip([['releases/manifest.json', '{"version":"1.3.11"}'], ['releases/manifest.json', '{"version":"1.3.10"}']]);
    const z = inspectZip(dup);
    assert.strictEqual(z.ok, false, JSON.stringify({ ok: z.ok, n: (z.entries || []).length }));
    assert.strictEqual(z.error, 'duplicate_entry');
    assert.strictEqual(z.entry, 'releases/manifest.json');
  });

  await check('NEG-22 (P2-6) TOCTOU: باینری میان دو دانلود عوض شود ⇒ fail', async () => {
    const t = baseTable();
    let zipCalls = 0;
    const goodZip = Buffer.from(t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip']);
    const respOf = (buf) => ({ status: 200, arrayBuffer: () => Promise.resolve(buf), text: () => Promise.resolve(buf.toString('utf8')), json: () => Promise.resolve(JSON.parse(buf.toString('utf8'))) });
    const inner = makeFake(t);
    const fetchImpl = async (url) => {
      if (url.endsWith('/continuous/payesh-cloud.zip')) {
        zipCalls++;
        if (zipCalls === 2) { const alt = Buffer.from(goodZip); alt[120] ^= 0xFF; return respOf(alt); }
        return respOf(goodZip);
      }
      return inner(url);
    };
    const c = createCollector({ fetchImpl, nowIso: () => '2026-12-08T00:00:00Z' });
    const r = await c.collect({ sha: GOOD_SHA, repo: 'r/x', expect: { version: '1.3.11', buildMin: 10000 } });
    assert.strictEqual(r.ok, false, r.lines.filter(l => l.startsWith('FAIL')).join('\n'));
    assert.ok(r.lines.some(l => l.includes('دو دانلود')), r.lines.join('\n'));
  });

  await check('NEG-23 (P2-4) محتوای درون zip با hash مانیفست بیرونی ناهم‌خوان (CRC سالم) ⇒ fail', async () => {
    const t = baseTable();
    const badZip = buildZip([['releases/manifest.json', t['https://github.com/r/x/releases/download/continuous/manifest.json']], ['client/app.js', 'Y-tampered']]);
    t['https://github.com/r/x/releases/download/continuous/payesh-cloud.zip'] = badZip;
    t['https://github.com/r/x/releases/download/continuous/SHA256SUMS'] = sha1(badZip) + '  payesh-cloud.zip\n' + sha1(t['https://github.com/r/x/releases/download/continuous/manifest.json']) + '  manifest.json';
    const r = await run(t);
    assert.strictEqual(r.ok, false, r.lines.filter(l => l.startsWith('FAIL')).join('\n'));
    assert.ok(r.lines.some(l => l.includes('client/app.js') && l.includes('مانیفست')), r.lines.join('\n'));
  });

  console.log(fails.length ? 'COLLECTOR-NEG-FAIL total=' + total + ' fail=' + fails.length + ' (' + fails.join(' | ') + ')' : 'COLLECTOR-NEG-OK total=' + total + ' fail=0');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log('COLLECTOR-NEG-FATAL — ' + ((e && e.stack) || e)); process.exit(2); });
