#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۱۴ — بکاپ برون‌مرزی (off-site replica) — آزمون‌ها

     RP-01  بدون تنظیم محیط ⇒ nothing sent, no crash, reason not_configured
     RP-02  کلید رپلیکا ساخته و پایدار می‌ماند (همان fingerprint پس از بارگذاری دوباره)
     RP-03  فشار: latest.json + daily/<file> + manifest.json فرستاده می‌شوند
     RP-04  محتوای آپلودشده متن رمزشده است (نه JSON پشتیبان)
     RP-05  محتوای رمزشده با کلید اشتباه باز نمی‌شود؛ با کلید درست باز می‌شود و SHA-256 می‌خواند
     RP-06  فشار تکراری با همان محتوا ⇒ skipped:unchanged (bandwidth سوخته نمی‌شود)
     RP-07  restore-replica (exportKey + downloadLatest) فایل اصلی را برمی‌گرداند
     RP-08  کلید رپلیکا هرگز در هیچ آپلودی ظاهر نمی‌شود
   اجرا: node tests/replica-backup-214.js   (بدون شبکه؛ صندوقچهٔ قلابی)
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const mod = require(path.join(ROOT, 'server/replica-push.js'));

let passed = 0, failed = 0;
const check = async (id, desc, fn) => {
  try { const d = await fn(); passed++; console.log(`PASS  ${id}  ${desc}${d ? '  → ' + d : ''}`); }
  catch (e) { failed++; console.log(`FAIL  ${id}  ${desc}  → ${String((e && e.message) || e)}`); }
};

const objects = new Map();
const calls = [];
mod.setFetch(async (url, opts = {}) => {
  const u = new URL(url);
  const method = (opts.method || 'GET').toUpperCase();
  const key = decodeURIComponent(u.pathname.replace(/^\/[^/]+\//, ''));
  calls.push({ method, key, body: String(opts.body || '') });
  const res = (status, text) => ({ ok: status < 300, status, text: async () => text, headers: { get: () => null } });
  if (method === 'PUT') { objects.set(key, String(opts.body || '')); return res(200, ''); }
  if (objects.has(key)) return res(200, objects.get(key));
  return res(404, '<Error><Code>NoSuchKey</Code></Error>');
});

process.env.PAYESH_REPLICA_ENDPOINT = 'https://s3.example.invalid';
process.env.PAYESH_REPLICA_BUCKET = 'replica-test';
process.env.PAYESH_REPLICA_ACCESS_KEY = 'AKIA-REPLICA-TEST';
process.env.PAYESH_REPLICA_SECRET = 'secret-replica-test';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-replica-'));
const DATA = path.join(TMP, 'data');
const DAILY = path.join(DATA, 'backups', 'daily');
fs.mkdirSync(DAILY, { recursive: true });

const meta = new Map();
const store = {
  all(name) { return name === 'users' ? [{ id: 1, role: 'manager', school_id: 1, name: 'مدیر آزمون' }] : []; },
  get(name, id) { return name === 'schools' ? { id: 1, name: 'مدرسهٔ آزمون' } : null; },
  getMeta(k, d) { return meta.has(k) ? meta.get(k) : d; },
  setMeta(k, v) { meta.set(k, v); },
};
/* یک پشتیبان روزانهٔ واقعی با همان مسیر mirror بسازیم */
const mirror = require(path.join(ROOT, 'server/mirror.js'));
mirror.refreshDaily(store, DAILY);
const newest = fs.readdirSync(DAILY).sort().pop();
const plainBytes = fs.readFileSync(path.join(DAILY, newest));

(async () => {
  await check('RP-01', 'بدون PAYESH_REPLICA_BUCKET ⇒ چیزی فرستاده نمی‌شود', async () => {
    const saved = process.env.PAYESH_REPLICA_BUCKET;
    delete process.env.PAYESH_REPLICA_BUCKET;
    const r = await mod.pushLatest({ store, dataDir: path.join(TMP, 'noenv'), dailyDir: DAILY, instance: 'testinst' });
    process.env.PAYESH_REPLICA_BUCKET = saved;
    assert(r.skipped === 'not_configured', 'expected not_configured, got ' + JSON.stringify(r));
    return 'not_configured';
  });

  await check('RP-02', 'کلید رپلیکا ساخته و در بارگذاری دوباره پایدار می‌ماند', async () => {
    const k1 = mod.loadOrCreateReplicaKey(DATA);
    const k2 = mod.loadOrCreateReplicaKey(DATA);
    assert(k1.key.equals(k2.key), 'key changed between loads');
    assert(k1.fingerprint === k2.fingerprint && k1.fingerprint.length === 16, 'fingerprint unstable');
    assert((fs.statSync(path.join(DATA, 'replica-key.json')).mode & 0o777) <= 0o600, 'key file permissions too open');
    return 'fingerprint ' + k1.fingerprint;
  });

  await check('RP-03', 'فشار ⇒ latest/daily/manifest فرستاده می‌شوند', async () => {
    const r = await mod.pushLatest({ store, dataDir: DATA, dailyDir: DAILY, instance: 'testinst' });
    assert(r.ok === true && r.file === newest, 'push failed: ' + JSON.stringify(r));
    for (const k of ['payesh/replica/testinst/latest.json', 'payesh/replica/testinst/daily/' + newest, 'payesh/replica/testinst/manifest.json']) {
      assert(objects.has(k), 'missing object ' + k);
    }
    return '3 objects';
  });

  await check('RP-04', 'محتوای آپلودشده متن رمزشده است، نه JSON پشتیبان', async () => {
    const uploaded = objects.get('payesh/replica/testinst/latest.json');
    assert(!uploaded.includes('"collections"'), 'plaintext backup leaked!');
    const env = JSON.parse(uploaded);
    assert(env.kind === 'payesh-replica' && env.alg === 'aes-256-gcm', 'not an envelope');
    assert(env.sha256 === mod.sha256hex(plainBytes), 'ciphertext side hash mismatch');
    return 'envelope ok';
  });

  await check('RP-05', 'بازگشایی با کلید درست/اشتباه', async () => {
    const uploaded = objects.get('payesh/replica/testinst/latest.json');
    const kp = mod.loadOrCreateReplicaKey(DATA);
    const ok = mod.decryptEnvelope(Buffer.from(uploaded, 'utf8'), kp.key);
    assert(ok.plain.equals(plainBytes), 'roundtrip bytes differ');
    const wrong = crypto.randomBytes(32);
    let threw = false;
    try { mod.decryptEnvelope(Buffer.from(uploaded, 'utf8'), wrong); } catch (e) { threw = true; }
    assert(threw, 'wrong key decrypted!');
    return 'aes-gcm enforced';
  });

  await check('RP-06', 'فشار دوباره با همان محتوا ⇒ unchanged و بدون آپلود تازه', async () => {
    const before = calls.length;
    const r = await mod.pushLatest({ store, dataDir: DATA, dailyDir: DAILY, instance: 'testinst' });
    assert(r.skipped === 'unchanged', 'expected unchanged, got ' + JSON.stringify(r));
    assert(calls.length === before, 're-uploaded unchanged snapshot');
    return 'bandwidth saved';
  });

  await check('RP-07', 'downloadLatest ⇒ بایت‌های فایل اصلی را برمی‌گرداند', async () => {
    const r = await mod.downloadLatest({ dataDir: DATA, instance: 'testinst' });
    assert(r.ok === true, 'download failed: ' + JSON.stringify(r));
    assert(r.buffer.equals(plainBytes), 'downloaded bytes differ');
    return 'roundtrip ok';
  });

  await check('RP-08', 'کلید رپلیکا هرگز در هیچ آپلودی ظاهر نمی‌شود', async () => {
    const kp = mod.loadOrCreateReplicaKey(DATA);
    const rawB64 = kp.key.toString('base64');
    for (const [k, v] of objects) assert(!v.includes(rawB64), 'key material leaked into ' + k);
    assert(mod.exportKey(DATA).fingerprint === kp.fingerprint, 'exportKey fingerprint mismatch');
    return 'no key leakage';
  });

  console.log(`\n${passed} موفق · ${failed} ناموفق`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
