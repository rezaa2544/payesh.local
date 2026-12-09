#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   پایلوت — قرارداد صف/رسید صندوقچهٔ سمت سرور (دستور جامع §۳)

   بازتولید ساختگی نقص‌های گزارش بازبینی مستقل روی SHA مبنا:
     • submit یک فایل ثابت برای هر دستگاه + read/merge/write ⇒ دو submit
       هم‌زمانِ یک دستگاه، ثبت گم می‌کند؛ پاکتِ ناخوانا «خالی» فرض و رونویسی می‌شود؛
       سقف ۲۰۰ با slice(-N) بی‌سروصدا حذف می‌کند.
     • drain: خطای خواندن نشان done ⇒ «نبود» فرض و دوباره اعمال می‌شود (تکرار)؛
       فایل JSON خراب بی‌سروصدا skip می‌شود؛ markDone شکست‌خورده بی‌سروصدا بلعیده
       و فایل pending حذف می‌شود؛ کاربر غیرفعال بی‌قرنطینه حذف می‌شود.
     • sync.push: تکرار UID با محتوای متفاوت ⇒ رسید duplicate (محتوای تازه گم می‌شود)؛
       fingerprint ذخیره‌شده هرگز مقایسه نمی‌شود.
     • چندنویسنده: بدون قفل، دو سرور روی یک صندوقچه می‌نویسند ⇒ قفل اجاره‌ای
       fail-closed با اقتصاد ردیف ۱۹۸ (صفر نوشتن در وضعیت پایدار).

   اجرا: node --experimental-sqlite tests/outbox-pilot.js
   خط آخر: OUTBOX-PILOT-OK checks=N | OUTBOX-PILOT-FAIL failures=N
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.resolve(__dirname, '..');
const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const outbox = require(path.join(ROOT, 'server', 'outbox.js'));
const sync = require(path.join(ROOT, 'server', 'sync.js'));
const leader = require(path.join(ROOT, 'server', 'leader.js'));

let checks = 0; const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.message) || e).split('\n').slice(0, 3).join(' | ')); }
}

/* صندوقچهٔ در حافظه با شمارش درخواست‌ها + گیت برای مسابقه */
const cfg = { enabled: true, endpoint: 'https://s3.test', bucket: 'bpilot', prefix: 'payesh/', secret: 'x'.repeat(32), accessKey: 'a' };
/* فیکِ صندوقچه: CAS-aware (اگر-نه-موجود/اگر-همین-نسخه) + getWithMeta —
   هم‌راستا با قرارداد fencing واقعی (P0-5). */
const objs = new Map();
const etags = new Map();
let etagSeq = 1;
const reqs = [];
let getGate = null;               // async fn: برای هر GET (کلید، ادامه) صدا می‌شود
let failPutFor = null;            // پیشوند کلیدهایی که PUT‌شان شکست می‌خورد
s3mem.ensureBucket = async () => cfg;
s3mem.usingMeta = () => ({ get: () => cfg, clear() {} });
s3mem.put = async (c, key, text, opts) => {
  if (failPutFor && String(key).startsWith(failPutFor)) throw new Error('put_failed_injected');
  const o = opts || {};
  if (o.ifNoneMatch === '*' && objs.has(key)) { const e = new Error('PreconditionFailed'); e.status = 412; throw e; }
  if (o.ifMatch != null) { const cur = etags.get(key); if (cur == null || cur !== o.ifMatch) { const e = new Error('PreconditionFailed'); e.status = 412; throw e; } }
  const etag = 'e' + (etagSeq++);
  reqs.push({ m: 'PUT', k: key }); objs.set(key, String(text)); etags.set(key, etag); return { key, etag, status: 200 };
};
s3mem.get = async (c, key) => {
  reqs.push({ m: 'GET', k: key });
  if (getGate) await getGate(key);
  if (!objs.has(key)) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  return objs.get(key);
};
/* P0-C: خواندن بایت‌به‌بیت — فیک هم باید بدهد وگرنه مسیر واقعی fetch می‌رود */
s3mem.getRaw = async (c, key) => {
  reqs.push({ m: 'GET-RAW', k: key });
  if (getGate) await getGate(key);
  if (!objs.has(key)) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  const bytes = Buffer.from(String(objs.get(key)), 'utf8');
  return { bytes: new Uint8Array(bytes), text: bytes.toString('utf8'), etag: etags.get(key) || null, status: 200 };
};
s3mem.getWithMeta = async (c, key) => {
  reqs.push({ m: 'GET', k: key });
  if (getGate) await getGate(key);
  if (!objs.has(key)) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  return { text: objs.get(key), etag: etags.get(key) || null, status: 200 };
};
s3mem.remove = async (c, key) => { reqs.push({ m: 'DELETE', k: key }); objs.delete(key); etags.delete(key); return { key }; };
s3mem.list = async (c, { prefix = '', max = 1000 } = {}) => {
  reqs.push({ m: 'LIST', k: prefix });
  const keys = [...objs.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, max).map(key => ({ key, size: objs.get(key).length }));
  return { keys, truncated: false, token: null };
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obpilot-'));
const A = openStore(path.join(dir, 'a.sqlite'));
const mgr = A.insert('users', { name: 'مدیر پایلوت', role: 'manager', active: true, username: 'mpilot', phone: '09120000999' });
const actorOf = (u) => ({ user: A.get('users', u.id), role: 'manager', device: { id: 'dev-1' } });
const actor = actorOf(mgr);
const items = (n, tag, extra) => Array.from({ length: n }, (_, i) => ({
  uid: 'up-' + tag + '-' + i, op: { collection: 'announcements', type: 'put', base_version: 0, data: { title: tag + ' ' + i, body: 'متن', date: '2026-12-01' } }, ...(extra || {}),
}));
const flat = (list) => list.map(i => Object.assign({ uid: i.uid }, i.op)); // شکل /api/sync برای mirror
const pendingKeys = () => [...objs.keys()].filter(k => k.startsWith('payesh/outbox/pending/'));
const pendingUids = () => pendingKeys().flatMap(k => { try { return JSON.parse(objs.get(k)).items.map(i => i.uid); } catch (e) { return []; } });
const rows = () => A.db.prepare("SELECT COUNT(*) n FROM records WHERE collection='announcements' AND deleted_at IS NULL").get().n;
const quarantine = () => [...objs.keys()].filter(k => k.includes('/quarantine/'));
const clearBucket = () => { for (const k of [...pendingKeys(), ...quarantine()]) objs.delete(k); objs.delete('payesh/outbox/leader.json'); };

(async () => {
  await check('S1 دو submit هم‌زمان یک دستگاه: هیچ ثبتی گم نمی‌شود', async () => {
    clearBucket();
    let barrier;
    getGate = async (key) => { if (!key.includes('/done/')) { if (barrier) await barrier; } };
    const p1 = outbox.submit(A, { user: actor.user, device: 'dev-1', items: items(5, 's1a') });
    const p2 = outbox.submit(A, { user: actor.user, device: 'dev-1', items: items(5, 's1b') });
    await new Promise(r => setTimeout(r, 30)); // هر دو به GET رسیدند
    barrier = Promise.resolve();
    const [r1, r2] = await Promise.all([p1, p2]);
    getGate = null;
    assert.ok(r1.ok && r2.ok, 'submit شکست خورد: ' + JSON.stringify([r1, r2]).slice(0, 200));
    const uids = new Set(pendingUids());
    assert.strictEqual(uids.size, 10, 'ثبت‌های گم‌شده: ' + (10 - uids.size) + ' از ' + uids.size);
  });

  await check('S2 پاکت ناخوانای موجود: submit آن را «خالی» فرض و رونویسی نمی‌کند', async () => {
    clearBucket();
    // پاکت معتبر پیشین با ۳ ردیف
    await outbox.submit(A, { user: actor.user, device: 'dev-2', items: items(3, 's2prev') });
    const key = pendingKeys()[0];
    // پاکت همان دستگاه خراب می‌شود (شبیه‌سازی خرابی ذخیره‌سازی)
    objs.set(key, '{corrupt');
    const r = await outbox.submit(A, { user: actor.user, device: 'dev-2', items: items(2, 's2new') });
    assert.ok(r.ok, 'submit تازه باید بپذیرد: ' + JSON.stringify(r).slice(0, 160));
    // submit نباید پاکت ناخوانا را خوانده و با «خالی» رونویسی کند
    assert.ok(objs.get(key) === '{corrupt' || pendingKeys().length > 1, 'پاکت پیشین رونویسی شد!');
    // ثبت‌های تازه در پاکت خودشان هستند
    const after = new Set(pendingUids());
    assert.strictEqual(after.size, 2, 'پس از submit: ' + after.size);
    for (const i of items(2, 's2new')) assert.ok(after.has(i.uid), 'ثبت تازه گم شد: ' + i.uid);
  });

  await check('S3 بیش از سقف: همه در چند پاکت؛ هیچ حذف خاموشی نیست', async () => {
    clearBucket();
    const r = await outbox.submit(A, { user: actor.user, device: 'dev-3', items: items(250, 's3') });
    assert.ok(r.ok, JSON.stringify(r).slice(0, 200));
    const uids = new Set(pendingUids());
    assert.strictEqual(uids.size, 250, 'حذف خاموش: ' + (250 - uids.size) + ' ردیف گم شد');
    assert.strictEqual(r.accepted, 250);
  });

  await check('S5 تکرار UID با محتوای متفاوت: رد صریح uid_payload_mismatch', async () => {
    const uid = 'up-dupe-1';
    const op1 = { uid, collection: 'announcements', type: 'put', base_version: 0, data: { title: 'نسخهٔ یک', body: 'متن', date: '2026-12-01' } };
    const r1 = sync.push(A, actor, { ops: [op1] });
    assert.strictEqual(r1.applied.length, 1);
    const n = rows();
    const op2 = Object.assign({}, op1, { data: Object.assign({}, op1.data, { title: 'نسخهٔ دو — متفاوت' }) });
    const r2 = sync.push(A, actor, { ops: [op2] });
    assert.strictEqual(rows(), n, 'محتوای متفاوت با UID تکراری نباید اثر جدید بگذارد');
    const rej = (r2.rejected || []).find(x => x.uid === uid);
    assert.ok(rej, 'رد صریح نیست: ' + JSON.stringify(r2).slice(0, 200));
    assert.strictEqual(rej.error, 'uid_payload_mismatch', 'خطای قراردادی: ' + rej.error);
  });

  await check('S6 تکرار UID با محتوای همان: رسید duplicate بدون اثر تازه', async () => {
    const uid = 'up-dupe-2';
    const op = { uid, collection: 'announcements', type: 'put', base_version: 0, data: { title: 'همان', body: 'متن', date: '2026-12-01' } };
    const r1 = sync.push(A, actor, { ops: [op] });
    assert.strictEqual(r1.applied.length, 1);
    const n = rows();
    const r2 = sync.push(A, actor, { ops: [Object.assign({}, op)] });
    assert.strictEqual(rows(), n);
    const a = (r2.applied || []).find(x => x.uid === uid);
    assert.ok(a && a.duplicate === true, JSON.stringify(r2).slice(0, 200));
  });

  await check('D1 خطای خواندن نشان done: سرور دوم دوباره اعمال نمی‌کند (fail-closed)', async () => {
    clearBucket();
    await outbox.mirror(A, actor, flat(items(1, 'd1')), { device_id: 'dev-1' });
    const d1 = await outbox.drain(A); // سرور اول اعمال + نشان done می‌نویسد
    assert.strictEqual(d1.applied, 1, JSON.stringify(d1).slice(0, 200));
    // همان پاکت دوباره (نشان done موجود می‌ماند)؛ سرور جایگزین B می‌خواندش
    await outbox.mirror(A, actor, flat(items(1, 'd1')), { device_id: 'dev-1' });
    // سرور اصلی از بین رفته ⇒ اجاره‌اش کهنه می‌شود و B پس از انقضا نقش را می‌گیرد
    objs.set('payesh/outbox/leader.json', JSON.stringify({
      v: 1, server_id: 'server-a', acquired_at: Date.now() - 3600_000, heartbeat_at: Date.now() - 1800_000, ttl_ms: 600000,
    }));
    const B = openStore(path.join(dir, 'd1b.sqlite'));
    const keyName = 'outbox:sign-key:' + outbox.serverTenant(A);
    B.setMeta(keyName, A.getMeta(keyName, null));
    const mgrB = B.insert('users', { name: 'مدیر پایلوت', role: 'manager', active: true, username: 'mpilot', phone: '09120000999' });
    assert.strictEqual(mgrB.id, mgr.id);
    const nB = B.db.prepare("SELECT COUNT(*) n FROM records WHERE collection='announcements' AND deleted_at IS NULL").get().n;
    let doneGetFailed = false;
    getGate = async (key) => { if (key.includes('/done/')) { doneGetFailed = true; throw new Error('done_get_injected'); } };
    const dB = await outbox.drain(B);
    getGate = null;
    assert.ok(doneGetFailed, 'سناریو برقرار نشد');
    assert.strictEqual(B.db.prepare("SELECT COUNT(*) n FROM records WHERE collection='announcements' AND deleted_at IS NULL").get().n, nB, 'خطای خواندن نشان ⇒ دوباره اعمال شد (تکرار!)');
    assert.ok((dB.done_read_failed || 0) >= 1, 'شمارش خطای خواندن نشان: ' + JSON.stringify(dB).slice(0, 200));
    assert.ok(pendingKeys().length >= 1, 'فایل pending باید برای تلاش دوباره بماند');
    B.close();
  });

  await check('D2 فایل JSON خراب در pending: قرنطینه و دیداری، نه skip خاموش', async () => {
    clearBucket();
    objs.set('payesh/outbox/pending/broken-1.json', '{not json');
    const d = await outbox.drain(A);
    assert.ok(quarantine().some(k => k.includes('broken-1')), 'قرنطینه نشد: ' + JSON.stringify(d).slice(0, 200));
    assert.ok((d.unreadable || 0) >= 1, 'شمارش ناخوانا: ' + JSON.stringify(d).slice(0, 200));
    assert.ok(!pendingKeys().includes('payesh/outbox/pending/broken-1.json'), 'از pending خارج نشد');
  });

  await check('D3 شکست markDone: فایل pending می‌ماند و اعلام می‌شود', async () => {
    clearBucket();
    await outbox.mirror(A, actor, flat(items(2, 'd3')), { device_id: 'dev-1' });
    failPutFor = 'payesh/outbox/done/';
    const d = await outbox.drain(A);
    failPutFor = null;
    assert.strictEqual(d.applied, 2);
    assert.ok((d.done_write_failed || 0) >= 1, 'اعلام شکست نشان: ' + JSON.stringify(d).slice(0, 200));
    assert.ok(pendingKeys().length >= 1, 'فایل pending برای تلاش دوباره باید می‌ماند');
  });

  await check('D4 کاربر غیرفعال: قرنطینه، نه حذف خاموش', async () => {
    clearBucket();
    // پاکت معتبر برای کاربری که غیرفعال می‌شود
    const teacher = A.insert('users', { name: 'دبیر پایلوت', role: 'teacher', active: true, username: 'tpilot', phone: '09120000888' });
    await outbox.submit(A, { user: A.get('users', teacher.id), device: 'dev-t', items: items(1, 'd4') });
    A.update('users', teacher.id, { active: false });
    const key = pendingKeys()[0];
    const d = await outbox.drain(A);
    assert.ok(quarantine().some(k => k.endsWith(path.basename(key))), 'قرنطینه نشد');
    assert.ok(!objs.has(key), 'فایل باید از pending خارج می‌شد');
    assert.strictEqual(d.applied, 0);
  });

  await check('D5 drain دوبارهٔ همان پاکت پس از اعمال: بدون اثر مضاعف', async () => {
    clearBucket();
    await outbox.mirror(A, actor, flat(items(1, 'd5')), { device_id: 'dev-1' });
    failPutFor = 'payesh/outbox/done/';
    await outbox.drain(A); // اعمال شد؛ نشان شکست خورد؛ فایل ماند
    failPutFor = null;
    const n = rows();
    const d2 = await outbox.drain(A);
    assert.strictEqual(rows(), n, 'اثر مضاعف!');
    assert.ok(d2.applied === 0, 'اعمال دوباره: ' + JSON.stringify(d2).slice(0, 200));
  });

  await check('L1 نویسندهٔ دوم با اجارهٔ تازهٔ دیگری: مردود not_leader', async () => {
    clearBucket();
    objs.set('payesh/outbox/leader.json', JSON.stringify({
      v: 1, server_id: 'other-server', acquired_at: Date.now(), heartbeat_at: Date.now(), ttl_ms: 600000,
    }));
    await outbox.mirror(A, actor, flat(items(1, 'l1')), { device_id: 'dev-1' });
    const n0 = rows();
    const d = await outbox.drain(A);
    assert.strictEqual(d.ok, false, JSON.stringify(d).slice(0, 200));
    assert.strictEqual(d.error, 'not_leader');
    assert.strictEqual(d.applied, 0, 'بدون اجاره هیچ اعمالی');
    assert.strictEqual(rows(), n0, 'هیچ ردیف تازه‌ای اعمال نشد');
    assert.ok(pendingKeys().length >= 1, 'ثبت‌ها در صندوقچه می‌مانند');
  });

  await check('L2 اجارهٔ کهنه: قابل گرفتن است', async () => {
    clearBucket();
    objs.set('payesh/outbox/leader.json', JSON.stringify({
      v: 1, server_id: 'other-server', acquired_at: Date.now() - 3600_000, heartbeat_at: Date.now() - 1800_000, ttl_ms: 600000,
    }));
    const l = await leader.acquire(A, cfg);
    assert.ok(l.ok, 'اجارهٔ کهنه باید گرفته شود: ' + JSON.stringify(l));
    const d = await outbox.drain(A); // حالا خودش اجاره دارد
    assert.strictEqual(d.ok, true, JSON.stringify(d).slice(0, 200));
  });

  await check('L3 از دست رفتن اجاره در میانهٔ drain: توقف فوری fail-closed', async () => {
    clearBucket();
    await outbox.mirror(A, actor, flat(items(2, 'l3')), { device_id: 'dev-1' });
    // اجاره از دور قبل مال همین سرور است (وضعیت پایدارِ ردیف ۱۹۸)
    // P0-A (قرارداد نو): اجارهٔ reuse فقط با نشانِ صریح fenced:true — و
    // etag در فیک (چون objs.set مستقیم است، etags را جدا ست می‌کنیم)
    objs.set('payesh/outbox/leader.json', JSON.stringify({
      v: 1, server_id: leader.serverIdOf(A), acquired_at: Date.now() - 30_000,
      heartbeat_at: Date.now() - 30_000, ttl_ms: 600000, fenced: true,
    }));
    etags.set('payesh/outbox/leader.json', 'eL3');
    let stolen = false;
    let heldGets = 0;
    getGate = async (key) => {
      if (key.includes('/leader.json')) {
        heldGets++;
        if (heldGets >= 2 && !stolen) { // خواندن ۱ = acquire (استفادهٔ دوباره)؛ ۲ = بازبینی درون‌چرخه‌ای
          stolen = true;
          objs.set('payesh/outbox/leader.json', JSON.stringify({
            v: 1, server_id: 'other-server', acquired_at: Date.now(), heartbeat_at: Date.now(), ttl_ms: 600000,
          }));
        }
      }
    };
    const d = await outbox.drain(A);
    getGate = null;
    assert.strictEqual(d.ok, false, JSON.stringify(d).slice(0, 300));
    assert.strictEqual(d.leader_lost, 'lease_taken', 'دلیل توقف: ' + JSON.stringify(d).slice(0, 200));
    assert.ok(stolen, 'سناریوی ربایش اعمال نشد');
    assert.ok(d.applied < 2, 'همه اعمال نشد: ' + d.applied);
    assert.ok(d.checked <= 2, 'پس از توقف، پاکت بیشتری خوانده نشد');
  });

  await check('L4 انتشار تجمیعی بدون اجارهٔ معتبر: مردود است', async () => {
    clearBucket();
    objs.set('payesh/outbox/leader.json', JSON.stringify({
      v: 1, server_id: 'other-server', acquired_at: Date.now(), heartbeat_at: Date.now(), ttl_ms: 600000,
    }));
    const r = await outbox.publishAll(A);
    assert.strictEqual(r.auth.ok, false);
    assert.strictEqual(r.auth.error, 'not_leader');
    assert.strictEqual(r.data.ok, false);
  });

  await check('L5 اقتصاد ردیف ۱۹۸ برای خودِ قفل: دور دوم drain همان سرور ⇒ صفر نوشتن leader', async () => {
    clearBucket();
    await outbox.mirror(A, actor, flat(items(1, 'l5a')), { device_id: 'dev-1' });
    await outbox.drain(A); // گرفتن نخستین = ۱ PUT leader
    await outbox.mirror(A, actor, flat(items(1, 'l5b')), { device_id: 'dev-1' });
    const leaderPuts = () => reqs.filter(r => r.m === 'PUT' && r.k.includes('/leader.json')).length;
    reqs.length = 0;
    await outbox.drain(A); // اجارهٔ مال خودم و تازه ⇒ استفادهٔ دوباره، بدون نوشتن
    assert.strictEqual(leaderPuts(), 0, 'نوشتن بی‌دلیل قفل: ' + JSON.stringify(reqs));
  });

  await check('S7 ارسال دوبارهٔ صف آفلاین با at تازه: duplicate، نه ردِ کاذب', async () => {
    const uid = 'up-retry-1';
    const mk = (at) => ({ uid, collection: 'announcements', type: 'put', base_version: 0, data: { title: 'یک اطلاعیه', body: 'متن', date: '2026-12-01' }, ...(at ? { at } : {}) });
    const r1 = sync.push(A, actor, { ops: [mk('2026-12-01T10:00:00.000Z')] });
    assert.strictEqual(r1.applied.length, 1);
    const n = rows();
    const r2 = sync.push(A, actor, { ops: [mk('2026-12-01T11:30:00.000Z')] }); // فقط at تازه — محتوای دامنه یکی
    assert.strictEqual(rows(), n);
    const a = (r2.applied || []).find(x => x.uid === uid);
    assert.ok(a && a.duplicate === true, 'باید duplicate باشد: ' + JSON.stringify(r2).slice(0, 220));
    // ولی تغییر محتوای واقعی با at برابر باز هم رد صریح است
    const r3 = sync.push(A, actor, { ops: [Object.assign({}, mk('2026-12-01T11:30:00.000Z'), { data: { title: 'یک اطلاعیهٔ دیگر', body: 'متن', date: '2026-12-01' } })] });
    const rej = (r3.rejected || []).find(x => x.uid === uid);
    assert.ok(rej && rej.error === 'uid_payload_mismatch', JSON.stringify(r3).slice(0, 200));
  });

  try { A.close && A.close(); } catch (e) { /* */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* */ }
  console.log(failures.length ? 'OUTBOX-PILOT-FAIL failures=' + failures.length + ' (' + failures.join(' | ') + ')' : 'OUTBOX-PILOT-OK checks=' + checks);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL fatal — ' + ((e && e.stack) || e)); process.exit(2); });
