// ردیف ۲۱۸ — همگام‌سازی دوسویهٔ اعتبار مدیر مدرسه (مالک ⇄ سرور مدرسه):
//   CS-01  وضعیت همگام: رسید، اعتبار مدیر را با همان rev مالک گزارش می‌کند.
//   CS-02  مدیر داخل مدرسه رمز را عوض می‌کند ⇒ دور بعدی poll، رسید رمز تازه را با rev+۱
//          گزارش می‌کند و رجیستری مالک دست‌نخورده می‌ماند (مالک باید همان را بگیرد).
//   CS-03  مالک بعد از گرفتن رمز محلی، رمز دیگری می‌گذارد (rev بالاتر) ⇒ روی سرور مدرسه
//          اعمال می‌شود و رسید همان را تأیید می‌کند — هیچ‌کدام دیگری را گم نمی‌کند.
//   CS-04  قرارداد پنل مالک: load() رسید مدیر را با rev جلوتر در فهرست می‌نویسد.
// خط آخر: CRED-SYNC-218-OK checks=N | CRED-SYNC-218-FAIL failures=N
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.join(__dirname, '..');
const sr = require(path.join(ROOT, 'server', 'school-registry.js'));
const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const { pbkdf2Hash } = require(path.join(ROOT, 'server', 'util.js'));
const { startStub } = require('./lib/s3-stub');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 4).join(' | ')); }
}

(async () => {
  const S = await startStub({ accessKey: 'ak-c', secret: 'sk-cred-218', bucket: 'payesh-cred' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs218-'));
  try {
    const cfg = s3mem.normalize(S.cfg);
    const store = openStore(path.join(dir, 'payesh.sqlite'));
    s3mem.usingMeta(store).set(Object.assign({}, cfg));
    store.setMeta('schools:bound', { school_id: 's-218', username: 'mgr', manager_rev: 1, instance: 'i-218' });

    const hashOwner = pbkdf2Hash('owner-pass');
    const plain = { v: 1, schools: [{ id: 's-218', name: 'مدرسهٔ ۲۱۸', active: true, manager: { username: 'mgr', name: 'مدیر', password_hash: hashOwner, rev: 1 } }], settings: {}, decisions: {}, rejected: [], grants: [] };
    let regRev = 1000;
    const publish = async () => { regRev += 1; await s3mem.put(cfg, cfg.prefix + sr.DIR.registry, JSON.stringify(sr.seal(cfg.secret, sr.K.registry, regRev, JSON.stringify(plain)))); };
    await publish();
    const mgrId = store.insert('users', { name: 'مدیر', role: 'manager', username: 'mgr', password_hash: hashOwner, phone_hash: hashOwner, active: true }).id;
    const readAck = async () => sr.open(cfg.secret, sr.K.ack, JSON.parse(await s3mem.get(cfg, cfg.prefix + sr.DIR.ack + 's-218.json'))).plain;
    const t0 = Date.UTC(2026, 10, 30, 8);

    await check('CS-01 همگام: رسید اعتبار مالک را با rev ۱ گزارش می‌کند', async () => {
      await sr.poll(store, { instance: 'i-218', now: t0 });
      const ack = await readAck();
      assert.strictEqual(ack.manager.username, 'mgr');
      assert.strictEqual(ack.manager.password_hash, hashOwner);
      assert.strictEqual(ack.manager.rev, 1);
    });

    const hashLocal = pbkdf2Hash('local-new-pass');
    await check('CS-02 تغییر رمز داخل مدرسه ⇒ رسید با rev ۲ و هش تازه گزارش می‌کند', async () => {
      store.update('users', mgrId, { password_hash: hashLocal, phone_hash: hashLocal });
      await sr.poll(store, { instance: 'i-218', now: t0 + 30_000 });
      const ack = await readAck();
      assert.strictEqual(ack.manager.password_hash, hashLocal);
      assert.strictEqual(ack.manager.rev, 2);
      /* و اعمال مالک در همان دور، رمز محلی را برنگردانده باشد */
      assert.strictEqual(store.get('users', mgrId).password_hash, hashLocal);
    });

    await check('CS-03 مالک با rev ۳ رمز تازه می‌گذارد ⇒ روی سرور اعمال و در رسید تأیید می‌شود', async () => {
      /* پنل مالک رمز محلی را گرفته (rev ۲) و حالا خودش عوض می‌کند */
      plain.schools[0].manager = { username: 'mgr', name: 'مدیر', password_hash: hashLocal, rev: 2 };
      await publish();
      const hashOwner2 = pbkdf2Hash('owner-second');
      plain.schools[0].manager = { username: 'mgr', name: 'مدیر', password_hash: hashOwner2, rev: 3 };
      await publish();
      await sr.poll(store, { instance: 'i-218', now: t0 + 60_000 });
      assert.strictEqual(store.get('users', mgrId).password_hash, hashOwner2);
      const ack = await readAck();
      assert.strictEqual(ack.manager.password_hash, hashOwner2);
      assert.strictEqual(ack.manager.rev, 3);
    });

    await check('CS-05 گره یتیم (ردیف ۲۱۹): school_id قدیمی با شناسهٔ مدیر (حتی تلفن به‌جای نام‌کاربری) به مدرسهٔ درست برمی‌گردد', async () => {
      plain.schools[0].manager = { username: '09120000146', name: 'مدیر', phone: '09120000146', password_hash: hashLocal, rev: 2 };
      await publish();
      store.update('users', mgrId, { phone: '09120000146' });
      store.setMeta('schools:bound', { school_id: 's-old-orphan', username: 'legacy-name', manager_rev: 1, instance: 'i-218' });
      await sr.poll(store, { instance: 'i-218', now: t0 + 90_000 });
      const b = store.getMeta('schools:bound', null);
      assert.strictEqual(b.school_id, 's-218');
      const ack = await readAck();
      assert.strictEqual(ack.school_id, 's-218');
      assert.strictEqual(ack.manager.rev, 3, 'پس از ترمیم، همگام‌سازی اعتبار هم از سر گرفته می‌شود');
    });

    await check('CS-04 پنل مالک رسید مدیر را در load() می‌گیرد (قرارداد کد)', async () => {
      const dart = fs.readFileSync(path.join(ROOT, 'apps/payesh/owner/lib/src/schools/school_registry.dart'), 'utf8');
      assert.ok(dart.includes("ackById['${s['id']}']?['manager']") || dart.includes('ackById['), 'adoption block');
      assert.ok(dart.includes('revA > revC'), 'rev guard');
      assert.ok(dart.includes("'password_hash': hashA"), 'hash adoption');
    });

    try { store.close(); } catch (e) { /* noop */ }
  } finally {
    try { await S.close(); } catch (e) { /* noop */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(failures.length ? `CRED-SYNC-218-FAIL failures=${failures.length}` : `CRED-SYNC-218-OK checks=${checks}`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); console.log('CRED-SYNC-218-FAIL failures=1'); process.exit(1); });
