#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   دستور مالک ۲۰۲۶-۱۲-۰۸ — آزمون پذیرش مستقل پنج P0 (بازتولید سپس رفع)

   هر سناریو «رفتار درست» را assert می‌کند؛ روی کد معیوب قرمز می‌شود و
   پس از رفع سبز. هیچ دادهٔ واقعی — صندوقچهٔ ساختگی در حافظه + SQLite موقت.
   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning tests/harness-p0-probe.cjs
   خط آخر: P0PROBE-OK total=N fail=0 | P0PROBE-RED total=N fail=M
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

let total = 0; const fails = [];
async function check(name, fn) {
  total++;
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { fails.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.message) || e).split('\n').slice(0, 4).join(' | ')); }
}

/* ── صندوقچهٔ ساختگی مشترک: CAS-aware + گیت‌های تزریق خرابی ───────── */
const cfg = { enabled: true, endpoint: 'https://s3.test', bucket: 'bp0', prefix: 'payesh/', secret: 'x'.repeat(32), accessKey: 'a' };
s3mem.ensureBucket = async () => cfg;
s3mem.usingMeta = () => ({ get: () => cfg, clear() {} });
const objs = new Map();   // key -> {text, etag}
let etagSeq = 1;
let failGet = null;       // fn(key) → خطای تزریقی یا null
let failPutFor = null;    // پیشوند PUT شکست‌خورده
let getDelay = null;      // fn(key) → انتظار (مسابقهٔ اجاره)
let putDelay = null;      // fn(key) → انتظار (مسابقهٔ اجاره)
let ignoreConditionals = false; // شبیه‌سازی store واقعی که شرط‌ها را نادیده می‌گیرد

s3mem.put = async (c, key, text, opts) => {
  if (failPutFor && String(key).startsWith(failPutFor)) { const e = new Error('put_failed_injected'); e.status = 503; throw e; }
  if (putDelay) await putDelay(key);
  const o = opts || {};
  if (!ignoreConditionals) {
    if (o.ifNoneMatch === '*') {
      if (objs.has(key)) { const e = new Error('PreconditionFailed'); e.status = 412; throw e; }
    }
    if (o.ifMatch != null) {
      const cur = objs.get(key);
      if (!cur || cur.etag !== o.ifMatch) { const e = new Error('PreconditionFailed'); e.status = 412; throw e; }
    }
  }
  const etag = 'e' + (etagSeq++);
  objs.set(key, { bytes: Buffer.from(String(text), 'utf8'), etag });
  return { key, etag, status: 200 };
};
/* P0-C: تزریق بایتِ خامِ واقعی (برای آزمون حفظ بیت‌به‌بیت) */
s3mem.__putRaw = (key, buf) => { objs.set(key, { bytes: Buffer.from(buf), etag: 'e' + (etagSeq++) }); };
/* نرمال‌سازی: آزمون‌ها ممکن است objs را مستقیم با {text} یا {bytes} بگذارند */
const bytesOf = (o) => (o.bytes != null ? o.bytes : Buffer.from(String(o.text), 'utf8'));
const textOf = (key) => bytesOf(objs.get(key)).toString('utf8');
s3mem.get = async (c, key) => {
  if (failGet) { const e = failGet(key); if (e) throw e; }
  if (getDelay) await getDelay(key);
  const o = objs.get(key);
  if (!o) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  return bytesOf(o).toString('utf8');
};
s3mem.getWithMeta = async (c, key) => {
  if (failGet) { const e = failGet(key); if (e) throw e; }
  if (getDelay) await getDelay(key);
  const o = objs.get(key);
  if (!o) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  return { text: bytesOf(o).toString('utf8'), etag: o.etag, status: 200 };
};
/* P0-C: خواندن بایت‌به‌بیت — بدون این، مسیر واقعی getRaw به fetch می‌رود */
s3mem.getRaw = async (c, key) => {
  if (failGet) { const e = failGet(key); if (e) throw e; }
  if (getDelay) await getDelay(key);
  const o = objs.get(key);
  if (!o) { const e = new Error('NoSuchKey'); e.status = 404; throw e; }
  const b = bytesOf(o);
  return { bytes: new Uint8Array(b), text: b.toString('utf8'), etag: o.etag, status: 200 };
};
s3mem.remove = async (c, key) => { objs.delete(key); return { key }; };
s3mem.list = async (c, { prefix = '', max = 1000 } = {}) => ({
  keys: [...objs.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, max).map(key => ({ key, size: bytesOf(objs.get(key)).length })),
  truncated: false, token: null,
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p0probe-'));
const rowsOf = (st) => st.db.prepare("SELECT COUNT(*) n FROM records WHERE collection='announcements' AND deleted_at IS NULL").get().n;
const mkStore = (name) => openStore(path.join(dir, name + '.sqlite'));
const A = mkStore('a');
const mgr = A.insert('users', { name: 'مدیر پ۰', role: 'manager', active: true, username: 'mp0', phone: '09120000000' });
const actorOf = (st, u) => ({ user: st.get('users', u.id), role: 'manager', device: { id: 'dev-1' } });
const actor = actorOf(A, mgr);

(async () => {
const pendingKeys = () => [...objs.keys()].filter(k => k.startsWith('payesh/outbox/pending/'));
const quarantineKeys = () => [...objs.keys()].filter(k => k.includes('/quarantine/'));
const doneKeys = () => [...objs.keys()].filter(k => k.startsWith('payesh/outbox/done/'));
const clearBucket = () => { for (const k of [...objs.keys()]) if (k.startsWith('payesh/outbox/')) objs.delete(k); leader.resetCapabilityCache(); };

const mkItem = (uid, data, extra) => ({ uid, op: Object.assign({ collection: 'announcements', type: 'put', base_version: 0, data }, extra || {}) });

/* ───────────────────────── P0-1 ───────────────────────── */
await check('P0-1a: JSON خراب ⇒ قرنطینه با بایتِ خام قابل‌بازیابی، سپس حذف pending', async () => {
  clearBucket();
  const r = await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1a-1', { title: 'یک', body: 'متن', date: '2026-12-01' })] });
  assert.ok(r.ok && r.accepted === 1, 'submit باید ok باشد: ' + JSON.stringify(r).slice(0, 150));
  const pk = pendingKeys()[0];
  objs.set(pk, { text: '{این json خراب است', etag: 'x' }); // پاکت خراب
  const d = await outbox.drain(A);
  const qk = quarantineKeys().find(k => k.endsWith(path.basename(pk)));
  assert.ok(qk, 'پاکت خراب باید قرنطینه شود');
  const q = JSON.parse(textOf(qk));
  assert.ok(q.raw_b64 && Buffer.from(q.raw_b64, 'base64').toString('utf8') === '{این json خراب است',
    'بایت خام باید قابل‌بازیابی محفوظ شود؛کلیدهای قرنطینه: ' + Object.keys(q).join(','));
  assert.ok(!pendingKeys().includes(pk), 'پس از قرنطینهٔ مؤثر، pending حذف می‌شود');
  assert.ok(d.rejected >= 1 && (d.unreadable || 0) >= 1, 'رد باید شمرده و دیده شود: ' + JSON.stringify(d).slice(0, 200));
});

await check('P0-1b: خطای GET مثل 503 ⇒ pending سرجایش می‌ماند، ok:false، بدون قرنطینهٔ null', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1b-1', { title: 'دو', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  failGet = (key) => { if (key === pk) { const e = new Error('HTTP 503'); e.status = 503; return e; } return null; };
  try {
    const d = await outbox.drain(A);
    assert.strictEqual(pendingKeys().includes(pk), true, 'خطای موقت خواندن نباید پاکت را حذف کند');
    assert.strictEqual(d.ok, false, 'خطای موقت نباید ok:true ظاهری بدهد: ' + JSON.stringify(d).slice(0, 200));
    assert.ok((d.read_failed || 0) >= 1, 'شمار read_failed لازم است');
    assert.strictEqual(quarantineKeys().length, 0, 'خطای موقت نباید قرنطینه بسازد');
  } finally { failGet = null; }
});

await check('P0-1c: قطعی شبکه (kind=network) ⇒ fail-closed و ماندن pending', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1c-1', { title: 'سه', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  failGet = (key) => { if (key === pk) { const e = new Error('به صندوقچه نرسیدیم'); e.kind = 'network'; return e; } return null; };
  try {
    const d = await outbox.drain(A);
    assert.strictEqual(pendingKeys().includes(pk), true, 'قطعی نباید پاکت را حذف کند');
    assert.strictEqual(d.ok, false, 'قطعی = نامعلوم ⇒ ok:false');
  } finally { failGet = null; }
});

await check('P0-1d: JSON خراب + شکست نوشتن قرنطینه ⇒ pending می‌ماند (هیچ چیز گم نمی‌شود)', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1d-1', { title: 'چهار', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  objs.set(pk, { text: 'نه json', etag: 'x' });
  failPutFor = 'payesh/outbox/quarantine/';
  try {
    const d = await outbox.drain(A);
    assert.strictEqual(pendingKeys().includes(pk), true, 'بدون قرنطینهٔ ذخیره‌شده، pending باید بماند');
    assert.ok((d.quarantine_write_failed || 0) >= 1, 'شکست قرنطینه باید شمرده شود: ' + JSON.stringify(d).slice(0, 200));
    assert.strictEqual(d.ok, false, 'گم‌شدن مسیر بازیابی نباید ok ظاهری داشته باشد');
  } finally { failPutFor = null; }
});

await check('P0-1e: 404 واقعی در میانهٔ drain ⇒ skip بی‌قرنطینه (رفتار درست می‌ماند)', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1e-1', { title: 'پنج', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  const phantom = pk.slice(0, -5) + '-gone.json'; // فایلِ .json که هنگام drain ناپدید می‌شود
  const listBefore = s3mem.list;
  s3mem.list = async (c, o) => { const l = await listBefore(c, o); return { keys: [...l.keys, { key: phantom, size: 1 }], truncated: false, token: null }; };
  try {
    const d = await outbox.drain(A);
    assert.strictEqual(quarantineKeys().length, 0, '404 نباید قرنطینه بسازد');
    assert.strictEqual(d.ok, true, '404 طبیعی است');
    assert.strictEqual(d.checked, 2, 'هر دو فایل (واقعی و محو) دیده شده‌اند');
  } finally { s3mem.list = listBefore; }
});

await check('P0-1f: payload بزرگ (ردیف ~۳۰KB بایت، زیر سقف ۳۲KB) خراب ⇒ قرنطینه با بایتِ خام بی‌گم؛ سالم ⇒ اعمال کامل', async () => {
  clearBucket();
  const big = 'ب'.repeat(15000); // ۳۰,۰۰۰ بایت UTF-8 — زیر سقف ۳۲,۷۶۸ بایتی هر ردیف (OB212-05)
  const r = await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1f-1', { title: 'عنوان', body: big, date: '2026-12-01' })] });
  assert.ok(r.ok && r.accepted === 1, 'submit بزرگ باید قبول شود: ' + JSON.stringify(r).slice(0, 150));
  const pk = pendingKeys()[0];
  assert.ok(pk, 'پاکت باید ساخته شده باشد');
  const corrupt = 'پیش‌متن‌' + big + '‌پس‌متن';
  objs.set(pk, { text: corrupt, etag: 'x' }); // بزرگ و خراب
  const d = await outbox.drain(A);
  const qk = quarantineKeys().find(k => k.endsWith(path.basename(pk)));
  assert.ok(qk, 'بزرگِ خراب هم قرنطینه می‌شود');
  const q = JSON.parse(textOf(qk));
  const recovered = Buffer.from(q.raw_b64, 'base64').toString('utf8');
  assert.strictEqual(recovered, corrupt, 'بایتِ خام دقیق بایت‌به‌بایت حفظ شده');
  assert.ok(d.rejected >= 1, JSON.stringify(d).slice(0, 160));
  /* سالمِ بزرگ: drain کامل بدون بُرش */
  const r2 = await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1f-2', { title: 'جایگزین', body: big, date: '2026-12-01' })] });
  assert.ok(r2.ok);
  const d2 = await outbox.drain(A);
  assert.ok(d2.ok && d2.applied >= 1, 'پاکت سالمِ بزرگ اعمال می‌شود: ' + JSON.stringify(d2).slice(0, 160));
  const row = A.db.prepare("SELECT data FROM records WHERE collection='announcements' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1").get();
  assert.ok(row && JSON.parse(row.data).body.length === big.length, 'بدنهٔ ۳۰KB بدون بُرش ثبت شد');
});

await check('P0-1g: پس از قرنطینه، retry همان عملیات با UID تازه ⇒ اعمال (مسیر بازیابی سرراست)', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1g-1', { title: 'پانزده', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  objs.set(pk, { text: '{{{', etag: 'x' });
  await outbox.drain(A); // قرنطینه + حذف pending
  assert.strictEqual(quarantineKeys().length, 1, 'قرنطینه شد');
  const r2 = await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p1g-1', { title: 'پانزده', body: 'متن', date: '2026-12-01' })] });
  assert.ok(r2.ok, 'submit دوباره همان UID پس از قرنطینه');
  const d2 = await outbox.drain(A);
  assert.ok(d2.ok && d2.applied >= 1, 'اعمال پس از بازیابی: ' + JSON.stringify(d2).slice(0, 160));
  assert.strictEqual(rowsOf(A) >= 1, true, 'اثر واقعی ثبت شد');
});

/* ───────────────────────── P0-2 ───────────────────────── */
await check('P0-2a: شکست PUT نشان done ⇒ done_write_failed شمرده و pending می‌ماند', async () => {
  clearBucket();
  const before = rowsOf(A);
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p2-1', { title: 'شش', body: 'متن', date: '2026-12-01' })] });
  failPutFor = 'payesh/outbox/done/';
  let d;
  try { d = await outbox.drain(A); } finally { failPutFor = null; }
  assert.strictEqual((d.done_write_failed || 0), 1, 'شکست نشان باید شمرده شود: ' + JSON.stringify(d).slice(0, 220));
  assert.strictEqual(d.ok, false, 'شکست نشان = موفقیت ساختگی ممنوع (P0-2): ' + JSON.stringify(d).slice(0, 220));
  assert.strictEqual(pendingKeys().length, 1, 'pending باید بماند');
  assert.strictEqual(doneKeys().length, 0, 'نشان نوشته نشده');
  assert.strictEqual(rowsOf(A), before + 1, 'اثر در SQLite اعمال شده');
});
await check('P0-2b: دور بعد — syncSeen ⇒ نشان done پس‌گفته و «سپس» pending حذف می‌شود', async () => {
  const d = await outbox.drain(A);
  assert.strictEqual(doneKeys().length, 1, 'نشان مشترک باید پس‌گفته شود: ' + JSON.stringify({ done: doneKeys(), d: d }).slice(0, 240));
  assert.strictEqual(pendingKeys().length, 0, 'پس از نشانِ تأییدشده، pending حذف می‌شود');
  assert.ok((d.seen_local || 0) >= 1, 'مسیر seen_local باید دیده شود');
});
await check('P0-2c (قرارداد نو P0-B دستور نهایی): بازگردانیِ SQLite قدیمی‌تر (B بدون رسید) ⇒ نشان done «مانع» نیست — آشتی: اعمال + شمار reconciled + نشان بازنویسی', async () => {
  /* دستور نهایی مالک: نشان done ≠ اثباتِ اثر در «این» پایگاه. skipِ خاموش
     یعنی از دست رفتن اثر در پایگاه بازیابی‌شده — قبلاً همین نقص بود و
     آزمون قدیمی آن را «رفتار درست» می‌دانست؛ اکنون قرارداد نو assert
     می‌شود: B اثر را می‌گیرد. */
  const B = mkStore('b-restore'); // پایگاه «قدیمی‌تر»: نه رسید دارد نه رکورد
  const mgrB = B.insert('users', { name: 'مدیر B', role: 'manager', active: true, username: 'mb0', phone: '09120000001' });
  // پاکت retry معتبر با همان UID (pending قبلی پس از drain موفقِ A آزاد شده)
  await outbox.mirror(B, { user: B.get('users', 1), role: 'manager', device: null }, [{ uid: 'p2-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'شش', body: 'متن', date: '2026-12-01' } }], { device_id: 'dev-1' });
  // اجارهٔ A (از drain قبل) را منقضی کنیم تا B بتواند بنویسد
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: 'old', acquired_at: Date.now() - 30 * 60_000, heartbeat_at: Date.now() - 20 * 60_000, ttl_ms: 600000, fenced: true }), etag: 'eX' });
  const d = await outbox.drain(B);
  assert.strictEqual(rowsOf(B), 1, 'پایگاه بازیابی‌شدهٔ بدون اثر، اثر را از پاکت معتبر می‌گیرد (آشتی): ' + JSON.stringify(d).slice(0, 240));
  assert.ok((d.reconciled || 0) >= 1, 'آشتی باید شمرده و دیدار باشد: ' + JSON.stringify(d).slice(0, 240));
  assert.strictEqual(doneKeys().length, 1, 'نشان با نتیجهٔ خود B بازنویسی شد (نه حذف)');
  assert.strictEqual(pendingKeys().length, 0, 'پس از آشتی مؤثر، pending آزاد می‌شود');
});
await check('P0-2d: بدون نشانِ قبلی و بدون رسید (پایگاه قدیمی‌تر) ⇒ اعمال، سپس نشان تازه — هیچ دور باطل گم نمی‌شود', async () => {
  clearBucket(); // نشان را برداریم تا سناریوی «هیچ‌کدام» بازتولید شود؛ رکورد در A هست ولی B نه
  const B = mkStore('b-restore2');
  B.insert('users', { name: 'مدیر B۲', role: 'manager', active: true, username: 'mb02', phone: '09120000002' });
  await outbox.submit(B, { user: B.get('users', 1), device: 'dev-2', items: [mkItem('p2-4', { title: 'هفت', body: 'متن', date: '2026-12-01' })] });
  const d = await outbox.drain(B);
  assert.strictEqual(rowsOf(B), 1, 'بدون نشان و رسید ⇒ اعمال مشروع');
  assert.strictEqual(doneKeys().length, 1, 'و بلافاصله نشان تازه');
  assert.strictEqual(pendingKeys().length, 0, 'و pending آزاد');
});

await check('P0-2e: پاکت چندآیتمی با شکست نشانِ یکی ⇒ پاکت می‌ماند؛ دور بعد backfill کامل و سپس آزادسازی', async () => {
  clearBucket();
  const before = rowsOf(A);
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p2e-1', { title: 'الف', body: 'متن', date: '2026-12-01' }), mkItem('p2e-2', { title: 'ب', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  const doneKey2 = 'payesh/outbox/done/p2e-2.json';
  failPutFor = doneKey2;
  let d;
  try { d = await outbox.drain(A); } finally { failPutFor = null; }
  assert.strictEqual((d.done_write_failed || 0), 1, 'شکست نشانِ آیتم دوم شمرده شود: ' + JSON.stringify(d).slice(0, 220));
  assert.strictEqual(d.ok, false, 'شکست نشان ⇒ ok:false');
  assert.strictEqual(pendingKeys().includes(pk), true, 'پاکت با نشانِ ناقص حذف نمی‌شود');
  assert.strictEqual(doneKeys().includes('payesh/outbox/done/p2e-1.json'), true, 'نشان آیتم سالم نوشته شده');
  /* دور بعد: نشانِ جاافتاده پس‌گفته و «سپس» پاکت آزاد می‌شود */
  const d2 = await outbox.drain(A);
  assert.strictEqual(d2.ok, true, 'دور بازیابی سبز: ' + JSON.stringify(d2).slice(0, 200));
  assert.strictEqual(doneKeys().length, 2, 'هر دو نشان کامل شد: ' + JSON.stringify(doneKeys()));
  assert.strictEqual(pendingKeys().length, 0, 'پس از نشانِ کامل، پاکت آزاد شد');
  assert.strictEqual(rowsOf(A), before + 2, 'هر دو اثر همان دور اول (بدون اعمال دوباره)');
});

/* ───────────────────────── P0-3 ───────────────────────── */
await check('P0-3b: رسید قدیمیِ هشِ کامل + retry با at تازه (پیش از مهاجرت) ⇒ رد صریحِ مستند', async () => {
  clearBucket();
  /* محدودیت صریح (دستور §P0-3): رسیدِ قدیمی فقط «هش» دارد نه payload؛ هشِ
     کاملِ قدیمی شامل at بود و هشِ تازه at را بیرون می‌گذارد ⇒ هیچ مقایسه‌ای
     بدون بایت‌های اصلی ممکن نیست. مسیر امن = ردِ صریح (نه موفقیت ساختگی و
     نه پذیرش کور)؛ پس از مهاجرتِ خودشفا (3a→3f) این پنجره بسته می‌شود. */
  const op = { uid: 'p3-1', collection: 'announcements', type: 'put', base_version: 0, at: '2026-12-01T09:00:00.000Z', data: { title: 'هشت', body: 'متن', date: '2026-12-01' } };
  A.syncMark('p3-1', actor.user.id, { fingerprint: sync.fingerprint(op), ack: { ok: true, id: 77 } }); // قالب قدیمی
  const op2 = Object.assign({}, op, { at: '2026-12-02T11:00:00.000Z' });
  const r = await sync.push(A, actor, { ops: [op2] });
  const rej = (r.rejected || []).find(x => x.uid === 'p3-1');
  assert.ok(rej && rej.error === 'uid_payload_mismatch', 'پنجرهٔ رسیدِ قدیمیِ بی-payload: ردِ صریح امن‌ترین است: ' + JSON.stringify(r).slice(0, 200));
});
await check('P0-3a: رسید قدیمی + ارسال دقیقاً همان عملیات ⇒ duplicate و مهاجرت به v2', async () => {
  /* 3b رد صریح داد ولی رسید را عوض نکرد؛ ارسالِ byte-به-byte همان عملیات: */
  const op = { uid: 'p3-1', collection: 'announcements', type: 'put', base_version: 0, at: '2026-12-01T09:00:00.000Z', data: { title: 'هشت', body: 'متن', date: '2026-12-01' } };
  const r = await sync.push(A, actor, { ops: [op] });
  const a = (r.applied || []).find(x => x.uid === 'p3-1');
  assert.ok(a && a.duplicate === true, 'همان عملیات قدیمی باید duplicate بگیرد: ' + JSON.stringify(r).slice(0, 200));
  const stored = JSON.parse(A.db.prepare("SELECT result FROM sync_log WHERE uid='p3-1'").get().result);
  assert.ok(stored.fingerprint && Number(stored.fingerprint.v) === 2, 'مهاجرت خودشفا به v2: ' + JSON.stringify(stored).slice(0, 140));
});
await check('P0-3f: پس از مهاجرت، retry با at تازه هم duplicate است', async () => {
  const op3 = Object.assign({}, { uid: 'p3-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'هشت', body: 'متن', date: '2026-12-01' } }, { at: '2026-12-03T11:00:00.000Z' });
  const r = await sync.push(A, actor, { ops: [op3] });
  const a = (r.applied || []).find(x => x.uid === 'p3-1');
  assert.ok(a && a.duplicate === true, 'پس از مهاجرت v2، at تازه ⇒ duplicate: ' + JSON.stringify(r).slice(0, 200));
});
await check('P0-3g: رسید قالب ۱.۳.۱۱ زنده (هش بی-id) + عملیات دارای id + at تازه ⇒ duplicate و مهاجرت به v2', async () => {
  clearBucket();
  /* بازبین: رسیدهای نسخهٔ زندهٔ ۱.۳.۱۱ با skip قدیمی {at,id,localId} ساخته
     شده‌اند؛ بی‌نامزد سوم، retryِ مشروعِ عملیاتِ دارای id پس از ارتقا
     ردِ کاذب می‌گرفت و uid مسموم می‌شد. */
  const op = { uid: 'p3g-1', collection: 'announcements', type: 'put', id: 31100, base_version: 1, data: { title: 'شانزده', body: 'متن', date: '2026-12-01' } };
  A.syncMark('p3g-1', actor.user.id, { fingerprint: sync.uidFingerprintLegacy1311(op), ack: { ok: true, id: 31100 } });
  const r1 = await sync.push(A, actor, { ops: [Object.assign({}, op, { at: '2026-12-07T10:00:00.000Z' })] });
  const a1 = (r1.applied || []).find(x => x.uid === 'p3g-1');
  assert.ok(a1 && a1.duplicate === true, 'رسید ۱.۳.۱۱ با at تازه ⇒ duplicate (نه mismatch): ' + JSON.stringify(r1).slice(0, 220));
  const stored = JSON.parse(A.db.prepare("SELECT result FROM sync_log WHERE uid='p3g-1'").get().result);
  assert.ok(stored.fingerprint && Number(stored.fingerprint.v) === 2, 'مهاجرت خودشفا به v2: ' + JSON.stringify(stored).slice(0, 140));
  /* پس از مهاجرت، «هدفِ متفاوت» با همان UID باید رد شود — پنجرهٔ بسته شد */
  const r2 = await sync.push(A, actor, { ops: [Object.assign({}, op, { id: 31101 })] });
  const rej2 = (r2.rejected || []).find(x => x.uid === 'p3g-1');
  assert.ok(rej2 && rej2.error === 'uid_payload_mismatch', 'پس از مهاجرت، هدفِ دیگر ⇒ mismatch: ' + JSON.stringify(r2).slice(0, 200));
});

await check('P0-3c: رسید قدیمی + محتوای متفاوت ⇒ uid_payload_mismatch (امنیت حفظ)', async () => {
  const op3 = { uid: 'p3-1', collection: 'announcements', type: 'put', base_version: 0, at: '2026-12-01T09:00:00.000Z', data: { title: 'تغییریافته', body: 'متن', date: '2026-12-01' } };
  const r = await sync.push(A, actor, { ops: [op3] });
  const rej = (r.rejected || []).find(x => x.uid === 'p3-1');
  assert.ok(rej && rej.error === 'uid_payload_mismatch', JSON.stringify(r).slice(0, 200));
});
await check('P0-3d: رسید v2 (تازه) + retry با at تازه ⇒ duplicate؛ محتوای متفاوت ⇒ mismatch', async () => {
  clearBucket();
  const op = { uid: 'p3-4', collection: 'announcements', type: 'put', base_version: 0, at: '2026-12-01T10:00:00.000Z', data: { title: 'نُه', body: 'متن', date: '2026-12-01' } };
  const r1 = await sync.push(A, actor, { ops: [op] });
  assert.ok((r1.applied || []).length === 1 && !(r1.applied[0].duplicate), 'پذیرش نخست');
  const stored = A.db.prepare("SELECT result FROM sync_log WHERE uid='p3-4'").get();
  assert.ok(stored && String(stored.result).includes('"v"'), 'رسید تازه باید نسخه‌دار باشد: ' + (stored && stored.result).slice(0, 120));
  const r2 = await sync.push(A, actor, { ops: [Object.assign({}, op, { at: '2026-12-01T12:00:00.000Z' })] });
  const a2 = (r2.applied || []).find(x => x.uid === 'p3-4');
  assert.ok(a2 && a2.duplicate === true, 'retry با at تازه ⇒ duplicate: ' + JSON.stringify(r2).slice(0, 200));
  const r3 = await sync.push(A, actor, { ops: [Object.assign({}, op, { data: { title: 'ده', body: 'متن', date: '2026-12-01' } })] });
  const rej3 = (r3.rejected || []).find(x => x.uid === 'p3-4');
  assert.ok(rej3 && rej3.error === 'uid_payload_mismatch', 'تغییر محتوا ⇒ mismatch');
});
await check('P0-3e: رسید ۱.۳.۱۰ (بدون fingerprint) + ارسال دوباره ⇒ duplicate بی‌خرابی', async () => {
  clearBucket();
  A.syncMark('p3-5', actor.user.id, { ack: { ok: true, id: 78 } }); // قالب ۱.۳.۱۰
  const op = { uid: 'p3-5', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'یازده', body: 'متن', date: '2026-12-01' } };
  const r = await sync.push(A, actor, { ops: [op] });
  const a = (r.applied || []).find(x => x.uid === 'p3-5');
  assert.ok(a && a.duplicate === true, JSON.stringify(r).slice(0, 200));
});

/* ───────────────────────── P0-4 ───────────────────────── */
await check('P0-4a: همان UID/محتوا با id هدف متفاوت (19001→19002) ⇒ uid_payload_mismatch', async () => {
  clearBucket();
  const op = { uid: 'p4-1', collection: 'announcements', type: 'put', id: 19001, base_version: 0, data: { title: 'دوازده', body: 'متن', date: '2026-12-01' } };
  A.syncMark('p4-1', actor.user.id, { fingerprint: { v: 2, fp: sync.uidFingerprint(op) }, ack: { ok: true, id: 19001 } });
  const r = await sync.push(A, actor, { ops: [Object.assign({}, op, { id: 19002 })] });
  const rej = (r.rejected || []).find(x => x.uid === 'p4-1');
  assert.ok(rej && rej.error === 'uid_payload_mismatch', 'تغییر هدف با همان UID باید رد صریح شود: ' + JSON.stringify(r).slice(0, 220));
});
await check('P0-4b: retry مشروع create (بدون id) با localId متفاوت ⇒ duplicate', async () => {
  clearBucket();
  const op = { uid: 'p4-2', collection: 'announcements', type: 'put', base_version: 0, localId: 421, data: { title: 'سیزده', body: 'متن', date: '2026-12-01' } };
  const r1 = await sync.push(A, actor, { ops: [op] });
  assert.ok((r1.applied || []).length === 1, 'پذیرش نخست create');
  const r2 = await sync.push(A, actor, { ops: [Object.assign({}, op, { localId: 999, at: '2026-12-05T00:00:00.000Z' })] });
  const a2 = (r2.applied || []).find(x => x.uid === 'p4-2');
  assert.ok(a2 && a2.duplicate === true, 'localId ناپایدار است؛ retry create ⇒ duplicate: ' + JSON.stringify(r2).slice(0, 200));
});
await check('P0-4c: del با id هدف متفاوت و همان UID ⇒ mismatch؛ با همان id ⇒ duplicate', async () => {
  clearBucket();
  const op = { uid: 'p4-3', collection: 'announcements', type: 'del', id: 55, base_version: 3 };
  A.syncMark('p4-3', actor.user.id, { fingerprint: { v: 2, fp: sync.uidFingerprint(op) }, ack: { ok: true } });
  const r1 = await sync.push(A, actor, { ops: [Object.assign({}, op, { id: 56 })] });
  const rej1 = (r1.rejected || []).find(x => x.uid === 'p4-3');
  assert.ok(rej1 && rej1.error === 'uid_payload_mismatch', 'del با هدف دیگر ⇒ mismatch: ' + JSON.stringify(r1).slice(0, 200));
  const r2 = await sync.push(A, actor, { ops: [Object.assign({}, op, { at: '2026-12-06T00:00:00.000Z' })] });
  const a2 = (r2.applied || []).find(x => x.uid === 'p4-3');
  assert.ok(a2 && a2.duplicate === true, 'del همان هدف ⇒ duplicate');
});
await check('P0-4d: مالک متفاوت با همان UID ⇒ uid_owner_mismatch (می‌ماند)', async () => {
  clearBucket();
  const op = { uid: 'p4-4', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'چهارده', body: 'متن', date: '2026-12-01' } };
  await sync.push(A, actor, { ops: [op] });
  const t = A.insert('users', { name: 'دبیر پ۰', role: 'teacher', active: true, username: 'tp0', phone: '09120000003' });
  const tActor = actorOf(A, t);
  const r = await sync.push(A, tActor, { ops: [op] });
  const rej = (r.rejected || []).find(x => x.uid === 'p4-4');
  assert.ok(rej && rej.error === 'uid_owner_mismatch', JSON.stringify(r).slice(0, 200));
});

/* ───────────────────────── P0-5 ───────────────────────── */
await check('P0-5a: مسابقهٔ دو متقاضی (هر دو «نبود» را خواندند، سپس هر دو PUT) ⇒ دقیقاً یک برنده', async () => {
  clearBucket();
  const B = mkStore('b-lease');
  B.insert('users', { name: 'مدیر B۳', role: 'manager', active: true, username: 'mb03', phone: '09120000004' });
  let readNone = 0; let bothRead; const bothReadP = new Promise(r => { bothRead = r; });
  getDelay = async (key) => {
    if (key === 'payesh/outbox/leader.json') {
      readNone++;
      if (readNone === 1) { /* هر دو در لحظهٔ «نبود» — با Promise باطل هم‌زمان می‌شویم */
      }
    }
  };
  /* بار اول: هر دو GET «نبود» را می‌بینند؛ PUT اول نگه داشته می‌شود تا GET دوم هم برسد */
  let firstPutHeld = true; let releaseFirstPut;
  const firstPutP = new Promise(r => { releaseFirstPut = r; });
  putDelay = async (key) => {
    if (key === 'payesh/outbox/leader.json' && firstPutHeld) { firstPutHeld = false; await firstPutP; }
  };
  getDelay = async (key) => {
    if (key === 'payesh/outbox/leader.json') { readNone++; if (readNone === 2) releaseFirstPut(); }
  };
  try {
    const [ra, rb] = await Promise.all([leader.acquire(A, cfg), leader.acquire(B, cfg)]);
    const wins = [ra, rb].filter(x => x.ok);
    assert.strictEqual(wins.length, 1, 'هر دو متقاضی برنده شدند — fencing نیست: ' + JSON.stringify([ra, rb]).slice(0, 300));
    const losers = [ra, rb].filter(x => !x.ok);
    assert.ok(losers.every(x => x.reason === 'lease_contended' || x.reason === 'lease_held' || x.reason === 'fencing_unavailable'),
      'بازنده باید ردِ صریح بگیرد: ' + JSON.stringify(losers));
  } finally { getDelay = null; putDelay = null; }
});
await check('P0-5b: انقضای اجارهٔ دیگری ⇒ گرفتن مشروع؛ مالکِ تازه ثبت (رفتار موجود می‌ماند)', async () => {
  clearBucket();
  const past = Date.now() - 20 * 60_000;
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: 'other', acquired_at: past, heartbeat_at: past, ttl_ms: 600000, fenced: false }), etag: 'e0' });
  const r = await leader.acquire(A, cfg);
  assert.strictEqual(r.ok, true, 'اجارهٔ منقضی دیگران قابل گرفتن است: ' + JSON.stringify(r).slice(0, 160));
  assert.strictEqual((JSON.parse(textOf('payesh/outbox/leader.json')).server_id === leader.serverIdOf(A)), true, 'مالک تازه ثبت شد');
});
await check('P0-5c: store بدون CAS (شرط‌ها نادیده) و بدون مجوز ⇒ fail-closed', async () => {
  clearBucket();
  ignoreConditionals = true;
  try {
    const r = await leader.acquire(A, cfg);
    assert.strictEqual(r.ok, false, 'بدون CAS نباید اجارهٔ «امن» ادعا شود: ' + JSON.stringify(r).slice(0, 220));
    assert.strictEqual(r.reason, 'fencing_unavailable', 'علت باید صریح باشد: ' + r.reason);
  } finally { ignoreConditionals = false; }
});
await check('P0-5d: store بدون CAS + مجوز صریح عملیاتی ⇒ اجاره با نشان unfenced (دیداری، نه پنهان)', async () => {
  clearBucket();
  const cfgU = Object.assign({}, cfg, { allow_unfenced: true });
  ignoreConditionals = true;
  try {
    const r = await leader.acquire(A, cfgU);
    assert.strictEqual(r.ok, true, 'با مجوز صریح، اجارهٔ بی‌fence مجاز است: ' + JSON.stringify(r).slice(0, 200));
    assert.strictEqual(r.unfenced, true, 'وضعیت unfenced باید در نتیجه دیداری باشد');
    const doc = JSON.parse(textOf('payesh/outbox/leader.json'));
    assert.strictEqual(doc.fenced, false, 'نشان unfenced داخل خود leader.json هم ثبت می‌شود');
  } finally { ignoreConditionals = false; }
});
await check('P0-5e: heartbeatِ نویسندهٔ رقیب (مالک نیست) ⇒ رد صریح', async () => {
  clearBucket();
  const r1 = await leader.acquire(A, cfg);
  assert.ok(r1.ok, 'اجارهٔ نخست');
  const B2 = mkStore('b-hb');
  B2.insert('users', { name: 'مدیر B۴', role: 'manager', active: true, username: 'mb04', phone: '09120000005' });
  const hb = await leader.heartbeat(B2, cfg);
  assert.strictEqual(hb.ok, false, 'قلب‌تپشِ غیرمالک باید رد شود: ' + JSON.stringify(hb).slice(0, 180));
});

await check('P0-5f: takeover مسابقه‌ای در میانهٔ acquire (رقیب بین خواندن و نوشتن شرطی) ⇒ ۴۱۲ ⇒ lease_contended', async () => {
  clearBucket();
  const B = mkStore('b-takeover');
  B.insert('users', { name: 'مدیر B۵', role: 'manager', active: true, username: 'mb05', phone: '09120000006' });
  /* رقیب در لحظهٔ PUT اول (تأخیر تزریقی) اجاره را با etag تازه می‌گیرد ⇒
     If-Matchِ متقاضی اول کهنه می‌شود ⇒ 412 */
  let injected = false;
  putDelay = async (key) => {
    if (key === 'payesh/outbox/leader.json' && !injected) {
      injected = true;
      objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: leader.serverIdOf(B), acquired_at: Date.now(), heartbeat_at: Date.now(), ttl_ms: 600000, fenced: true }), etag: 'eRIVAL' });
    }
  };
  try {
    const r = await leader.acquire(A, cfg);
    assert.strictEqual(r.ok, false, 'If-Matchِ کهنه باید 412 بدهد: ' + JSON.stringify(r).slice(0, 200));
    assert.strictEqual(r.reason, 'lease_contended', 'علت: ' + r.reason);
    const now = JSON.parse(textOf('payesh/outbox/leader.json'));
    assert.strictEqual(now.server_id, leader.serverIdOf(B), 'رقیب سرِ کار می‌ماند — بازنویسی بی‌شرط رخ نداد');
  } finally { putDelay = null; }
});

await check('P0-5g: GET بی-ETag در مسیر CAS ⇒ fail-closed (leader_etag_unavailable) — نه نوشتن بی‌شرط با ادعای fence', async () => {
  clearBucket();
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: 'other', acquired_at: Date.now() - 20 * 60_000, heartbeat_at: Date.now() - 11 * 60_000, ttl_ms: 600000, fenced: true }), etag: null });
  const r = await leader.acquire(A, cfg);
  assert.strictEqual(r.ok, false, 'بدون ETag نباید «fenced» ادعا شود: ' + JSON.stringify(r).slice(0, 200));
  assert.strictEqual(r.reason, 'leader_etag_unavailable', 'علت صریح: ' + r.reason);
  const now = JSON.parse(textOf('payesh/outbox/leader.json'));
  assert.strictEqual(now.server_id, 'other', 'اجارهٔ رقیب بازنویسی نشد');
  const hb = await leader.heartbeat(A, cfg);
  assert.strictEqual(hb.ok, false, 'heartbeat بی-ETag هم fail-closed: ' + JSON.stringify(hb).slice(0, 160));
});

await check('P0-5h: drain با اجارهٔ بی‌fence (مجوز صریح) ⇒ unfenced در نتیجه دیداری است', async () => {
  clearBucket();
  ignoreConditionals = true; // شبیه‌سازی store بدون CAS
  process.env.PAYESH_ALLOW_UNFENCED_LEASE = '1';
  try {
    await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('p5h-1', { title: 'هفده', body: 'متن', date: '2026-12-01' })] });
    const d = await outbox.drain(A);
    assert.strictEqual(d.ok, true, 'با مجوز صریح drain اجرا می‌شود: ' + JSON.stringify(d).slice(0, 200));
    assert.strictEqual(d.unfenced, true, 'وضعیت unfenced باید در نتیجهٔ drain دیداری باشد — نه پنهان: ' + JSON.stringify(d).slice(0, 200));
  } finally { delete process.env.PAYESH_ALLOW_UNFENCED_LEASE; ignoreConditionals = false; }
});

/* ═════════════════ P0-A (دستور نهایی مالک): اجاره، CAS، ایمنی تک‌نویسنده ═════════════════ */
await check('FA1 (P0-A — بازتولید پروب مالک): بدون CAS و بدون مجوز، حتی اجارهٔ تازهٔ خودِ سرور هم پذیرفته نمی‌شود', async () => {
  clearBucket();
  ignoreConditionals = true; // store بدون CAS
  const me = leader.serverIdOf(A);
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: me, acquired_at: Date.now() - 30_000, heartbeat_at: Date.now() - 10_000, ttl_ms: 600000, fenced: false }), etag: 'eF1' });
  try {
    const r = await leader.acquire(A, cfg);
    assert.strictEqual(r.ok, false, 'reuse بدون CAS/مجوز ممنوع — قبلاً {leaseOk:true,reused:true,unfenced:false} می‌داد: ' + JSON.stringify(r).slice(0, 200));
    assert.strictEqual(r.reason, 'fencing_unavailable', 'علت صریح: ' + JSON.stringify(r).slice(0, 160));
  } finally { ignoreConditionals = false; }
});
await check('FA2 (P0-A): بدون CAS + مجوز صریح + سندِ بی‌نشان fenced ⇒ اجاره با unfenced:true صادق (نه unfenced:false دروغین)', async () => {
  clearBucket();
  ignoreConditionals = true;
  process.env.PAYESH_ALLOW_UNFENCED_LEASE = '1';
  const me = leader.serverIdOf(A);
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: me, acquired_at: Date.now() - 30_000, heartbeat_at: Date.now() - 10_000, ttl_ms: 600000 }), etag: 'eF2' });
  try {
    const r = await leader.acquire(A, cfg);
    assert.strictEqual(r.ok, true, 'با مجوز صریح مجاز: ' + JSON.stringify(r).slice(0, 160));
    assert.strictEqual(r.unfenced, true, 'سند بی‌نشان fenced هرگز fenced فرض نمی‌شود — وضعیت صادق: ' + JSON.stringify(r).slice(0, 160));
  } finally { delete process.env.PAYESH_ALLOW_UNFENCED_LEASE; ignoreConditionals = false; }
});
await check('FA3 (P0-A): با CAS و سندِ fenced:false (اجارهٔ قدیمی بی‌fence) ⇒ reuse بی‌تحقیق ممنوع — ارتقای CAS به fenced:true', async () => {
  clearBucket();
  const me = leader.serverIdOf(A);
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: me, acquired_at: Date.now() - 30_000, heartbeat_at: Date.now() - 10_000, ttl_ms: 600000, fenced: false }), etag: 'eF3' });
  const r = await leader.acquire(A, cfg);
  assert.strictEqual(r.ok, true, 'با CAS ارتقا ممکن است: ' + JSON.stringify(r).slice(0, 160));
  const doc = JSON.parse(textOf('payesh/outbox/leader.json'));
  assert.strictEqual(doc.fenced, true, 'سند باید با نشانِ fenced:true بازنویسی شده باشد (ارتقا، نه reuse بی‌تحقیق): ' + JSON.stringify(doc).slice(0, 160));
});
await check('FA4 (P0-A): heartbeat بدون CAS و بدون مجوز ⇒ رد صریح (تمدید هم «نوشتن» است)', async () => {
  clearBucket();
  ignoreConditionals = true;
  const me = leader.serverIdOf(A);
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: me, acquired_at: Date.now() - 30_000, heartbeat_at: Date.now() - 10_000, ttl_ms: 600000, fenced: false }), etag: 'eF4' });
  try {
    const hb = await leader.heartbeat(A, cfg);
    assert.strictEqual(hb.ok, false, 'تمدید بی‌CAS/مجوز ممنوع: ' + JSON.stringify(hb).slice(0, 160));
    assert.strictEqual(hb.reason, 'fencing_unavailable', 'علت صریح: ' + JSON.stringify(hb).slice(0, 160));
  } finally { ignoreConditionals = false; }
});
await check('FA5 (P0-A): barrier با دو فرایند واقعی روی صندوقچهٔ HTTP — دقیقاً یک برنده', async () => {
  const http = require('node:http');
  const objects = new Map(); const etags2 = new Map(); let etagSeq = 0;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const parts = u.pathname.split('/').filter(Boolean);
    const send = (code, body, type = 'application/xml') => { res.writeHead(code, { 'content-type': type }); res.end(body); };
    if (req.method === 'GET' && parts.length === 0) return send(200, `<ListAllMyBucketsResult><Buckets><Bucket><Name>bp2p</Name></Bucket></Buckets></ListAllMyBucketsResult>`);
    if (parts[0] !== 'bp2p') return send(404, '<Error><Code>NoSuchBucket</Code></Error>');
    const key = parts.slice(1).join('/');
    if (req.method === 'GET' && u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') || '';
      const keys = [...objects.keys()].filter(k => k.startsWith(prefix)).sort();
      return send(200, '<ListBucketResult><IsTruncated>false</IsTruncated>' + keys.map(k => `<Contents><Key>${k}</Key><Size>${objects.get(k).length}</Size></Contents>`).join('') + '</ListBucketResult>');
    }
    if (req.method === 'PUT') {
      const inm = req.headers['if-none-match']; const im = req.headers['if-match'];
      if (inm === '*' && objects.has(key)) return send(412, '<Error><Code>PreconditionFailed</Code></Error>');
      if (im != null) { const cur = etags2.get(key); if (cur == null || ('"' + cur + '"') !== im) return send(412, '<Error><Code>PreconditionFailed</Code></Error>'); }
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => { objects.set(key, Buffer.concat(chunks).toString('utf8')); const et = ++etagSeq; etags2.set(key, et); res.writeHead(200, { etag: '"' + et + '"' }); res.end(''); });
      return;
    }
    if (req.method === 'DELETE') { objects.delete(key); etags2.delete(key); return send(204, ''); }
    if (objects.has(key)) { res.writeHead(200, { etag: etags2.has(key) ? '"' + etags2.get(key) + '"' : '' }); res.end(objects.get(key)); return; }
    return send(404, '<Error><Code>NoSuchKey</Code></Error>');
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const { spawn } = require('node:child_process');
  const childSrc = 'const path=require("path");const ROOT=process.argv[2];const PORT=Number(process.argv[3]);' +
    'const s3mem=require(path.join(ROOT,"server","s3mem.js"));const leader=require(path.join(ROOT,"server","leader.js"));' +
    'const cfg={enabled:true,endpoint:"http://127.0.0.1:"+PORT,bucket:"bp2p",prefix:"payesh/",accessKey:"a",secret:"s".repeat(32)};' +
    'const stub={getMeta:()=>null,setMeta:()=>{}};' +
    'leader.acquire(stub,cfg).then(r=>{console.log("RESULT "+JSON.stringify({ok:!!r.ok,reason:r.reason||null,unfenced:!!r.unfenced}));process.exit(0);}).catch(()=>{console.log("RESULT "+JSON.stringify({ok:false,reason:"child_threw"}));process.exit(0);});';
  const childPath = path.join(dir, 'barrier-child.cjs');
  fs.writeFileSync(childPath, childSrc, 'utf8');
  const run1 = new Promise(r => { const p = spawn(process.execPath, [childPath, ROOT, String(port)], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', () => {}); p.on('exit', () => r(out)); });
  const run2 = new Promise(r => { const p = spawn(process.execPath, [childPath, ROOT, String(port)], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', () => {}); p.on('exit', () => r(out)); });
  const [o1, o2] = await Promise.all([run1, run2]);
  srv.close();
  const parse = (o) => { const m = o.match(/RESULT (\{.*\})/); return m ? JSON.parse(m[1]) : { ok: false, reason: 'no_result:' + o.slice(0, 80) }; };
  const r1 = parse(o1), r2 = parse(o2);
  const winners = [r1, r2].filter(x => x.ok);
  assert.strictEqual(winners.length, 1, 'دقیقاً یک برنده — دو برنده = دو رهبر: ' + JSON.stringify([r1, r2]));
  assert.ok([r1, r2].some(x => !x.ok && (x.reason === 'lease_held' || x.reason === 'lease_contended')), 'بازنده با علت صریح رد شود: ' + JSON.stringify([r1, r2]));
  const leaderDoc = objects.get('payesh/outbox/leader.json');
  assert.ok(leaderDoc, 'سند اجاره نوشته شد');
  assert.strictEqual(JSON.parse(leaderDoc).fenced, true, 'اجارهٔ برنده fenced است');
});
await check('FA6 (P0-A): شکست موقتِ پروب «پشتیبانی‌نداشتن دائمی» نیست — کش نمی‌شود و دور بعد درست آزموده می‌شود', async () => {
  clearBucket();
  leader.resetCapabilityCache();
  failPutFor = 'payesh/outbox/leader-probe';
  let first;
  try { first = await leader.supportsConditionalWrites(cfg); } finally { failPutFor = null; }
  assert.strictEqual(first, false, 'شکست موقت ⇒ false (نامعلوم)');
  const second = await leader.supportsConditionalWrites(cfg);
  assert.strictEqual(second, true, 'دور بعد بدون شکست ⇒ true — کشِ منفیِ نامعلوم ممنوع: ' + second);
  leader.resetCapabilityCache();
});
await check('FA7 (P0-A): کلید پروب برای هر تلاش یکتاست — دو فرایند روی یک کلید پروب مسابقه نمی‌سازند', async () => {
  clearBucket();
  leader.resetCapabilityCache();
  const seen = [];
  const realPut = s3mem.put;
  s3mem.put = async (c, key, text, opts) => { if (String(key).includes('leader-probe')) seen.push(String(key)); return realPut(c, key, text, opts); };
  try {
    await leader.supportsConditionalWrites(cfg);
    leader.resetCapabilityCache();
    await leader.supportsConditionalWrites(cfg);
  } finally { s3mem.put = realPut; }
  assert.strictEqual(seen.length >= 2, true, 'پروب اجرا شد: ' + seen.length);
  /* هر پروب دو PUT روی «کلید خودش» می‌زند (ساخت + آزمون 412)؛ یکتاییِ
     موردنظر = کلیدهای متمایز بین تلاش‌ها */
  assert.ok(new Set(seen).size >= 2, 'هر تلاش کلیدِ یکتا (پسوند تصادفی) — برخورد میان‌فرایندی ممنوع: ' + seen.join(' | '));
  leader.resetCapabilityCache();
});

/* ═════════════════ P0-B: نشان done ≠ اثباتِ اثر در «این» پایگاه ═════════════════ */
await check('FB1 (P0-B — بازتولید پروب مالک): B بازگردانی‌شدهٔ قدیمی + پاکت معتبر retry ⇒ applied=1 و rows=1 (نه checked=1,applied=0,skipped=1)', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('fb1-1', { title: 'هشت', body: 'متن', date: '2026-12-01' })] });
  const dA = await outbox.drain(A);
  assert.strictEqual(dA.applied, 1, 'A اعمال کرد: ' + JSON.stringify(dA).slice(0, 160));
  const B = mkStore('fb1-b'); // مثل restore از پشتیبانِ قدیمی‌تر: نه رکورد نه رسید
  B.insert('users', { name: 'مدیر FB1', role: 'manager', active: true, username: 'mfb1', phone: '09120000011' });
  // همان عملیات را با همان UID دوباره منتشر می‌کنیم (پاکت retry معتبر) —
  // mirror عملیاتِ «تخت» می‌گیرد (شکلِ جریان sync)
  await outbox.mirror(B, { user: B.get('users', 1), role: 'manager', device: null }, [{ uid: 'fb1-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'هشت', body: 'متن', date: '2026-12-01' } }], { device_id: 'dev-1' });
  // اجارهٔ A را منقضی کنیم
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: 'old', acquired_at: Date.now() - 30 * 60_000, heartbeat_at: Date.now() - 20 * 60_000, ttl_ms: 600000, fenced: true }), etag: 'eY' });
  const dB = await outbox.drain(B);
  assert.strictEqual(dB.applied, 1, 'اثر باید در B هم بنشیند (قبلاً applied=0,skipped=1 بود): ' + JSON.stringify(dB).slice(0, 240));
  assert.strictEqual(rowsOf(B), 1, 'رکورد در B ساخته شد: ' + rowsOf(B));
  assert.strictEqual(pendingKeys().length, 0, 'پس از آشتی مؤثر آزاد شد');
});
await check('FB2 (P0-B): آشتیِ ناموفق (رد sync) ⇒ نشانِ اصلی حفظ، pending می‌ماند، reconcile_failed شمرده، ok:false', async () => {
  clearBucket();
  // نشانِ «اعمال‌شدهٔ» سرور دیگر + پاکتِ retry که روی B رد می‌شود (delِ غایب)
  objs.set('payesh/outbox/done/fb2-1.json', { text: JSON.stringify({ uid: 'fb2-1', result: 'applied', at: '2026-12-08T00:00:00Z' }), etag: 'eD' });
  const B = mkStore('fb2-b');
  B.insert('users', { name: 'مدیر FB2', role: 'manager', active: true, username: 'mfb2', phone: '09120000012' });
  await outbox.mirror(B, { user: B.get('users', 1), role: 'manager', device: null }, [{ uid: 'fb2-1', collection: 'announcements', type: 'del', id: 424242, base_version: 7 }], { device_id: 'dev-1' });
  const dB = await outbox.drain(B);
  assert.strictEqual(dB.applied, 0, 'رد شد');
  assert.ok((dB.reconcile_failed || 0) >= 1, 'آشتیِ ناموفق باید شمرده شود: ' + JSON.stringify(dB).slice(0, 240));
  assert.strictEqual(dB.ok, false, 'از دست رفتن اثر نباید ok ظاهری بدهد');
  assert.strictEqual(pendingKeys().length, 1, 'پاکت باید بماند تا مسیر آشتی باز بماند');
  const marker = JSON.parse(textOf('payesh/outbox/done/fb2-1.json'));
  assert.strictEqual(marker.result, 'applied', 'نشانِ اصلی (اعمال‌شدهٔ سرور دیگر) بازنویسی با rejected نمی‌شود: ' + JSON.stringify(marker));
});
await check('FB3 (P0-B): پس از آشتیِ موفق، دور بعد ⇒ skip با رسید (بدون اعمال دوباره/بدون رکورد دوم)', async () => {
  // ادامهٔ وضعیت FB1: همان UID را دوباره منتشر و drain کن (اجاره را منقضی می‌کنیم)
  await outbox.mirror(A, { user: actor.user, role: 'manager', device: null }, [{ uid: 'fb1-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'هشت', body: 'متن', date: '2026-12-01' } }], { device_id: 'dev-1' });
  objs.set('payesh/outbox/leader.json', { text: JSON.stringify({ v: 1, server_id: 'old', acquired_at: Date.now() - 30 * 60_000, heartbeat_at: Date.now() - 20 * 60_000, ttl_ms: 600000, fenced: true }), etag: 'eZ' });
  const before = rowsOf(A);
  const d = await outbox.drain(A);
  assert.ok((d.seen_local || 0) >= 1 || d.skipped >= 1, 'با رسید محلی skip: ' + JSON.stringify(d).slice(0, 200));
  assert.strictEqual(rowsOf(A), before, 'بدون رکورد دوم — رسید UID مانع تکرار');
});

/* ═════════════════ P0-C: حفظ بیت‌به‌بیت بایت خام + ۴۰۴ باکت ═════════════════ */
await check('FC1 (P0-C — بازتولید پروب مالک): بایتِ غیر-UTF-8 بیت‌به‌بیت در قرنطینه حفظ می‌شود (Buffer، نه متن‌گشاییِ مخرب)', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('fc1-1', { title: 'نُه', body: 'متن', date: '2026-12-01' })] });
  const pk = pendingKeys()[0];
  const rawBytes = Buffer.concat([Buffer.from('{"x":"', 'utf8'), Buffer.from([0xFF, 0xFE, 0xC3, 0x28, 0x00, 0x41]), Buffer.from('"}', 'utf8')]);
  s3mem.__putRaw(pk, rawBytes); // پاکت با بایت واقعاً نامعتبر
  const d = await outbox.drain(A);
  const qk = quarantineKeys().find(k => k.endsWith(path.basename(pk)));
  assert.ok(qk, 'باید قرنطینه شود: ' + JSON.stringify(d).slice(0, 200));
  const q = JSON.parse(textOf(qk));
  const back = Buffer.from(q.raw_b64, 'base64');
  assert.strictEqual(Buffer.compare(back, rawBytes), 0, 'بایت باید بیت‌به‌بیت همان ورودی باشد — متن‌گشایی UTF-8 بایت 0xFF/0xFE/0x00 را خراب می‌کرد: ' + back.toString('hex').slice(0, 40));
});
await check('FC2 (P0-C): خطای LIST (باکت ۴۰۴/۵xx) ⇒ ok:false و list_failed — «صندوقچهٔ خالی» ظاهر نمی‌شود', async () => {
  clearBucket();
  await outbox.submit(A, { user: actor.user, device: 'dev-1', items: [mkItem('fc2-1', { title: 'ده', body: 'متن', date: '2026-12-01' })] });
  const realList = s3mem.list;
  s3mem.list = async () => { const e = new Error('NoSuchBucket'); e.status = 404; throw e; };
  try {
    const d = await outbox.drain(A);
    assert.strictEqual(d.ok, false, 'خطای فهرست = نامعلوم ⇒ ok:false: ' + JSON.stringify(d).slice(0, 200));
    assert.strictEqual(d.error, 'list_failed', 'کلاس خطا صریح: ' + JSON.stringify(d).slice(0, 200));
    assert.strictEqual(d.checked, 0, 'هیچ آیتمی خوانده نشده');
    assert.strictEqual(pendingKeys().length, 1, 'پاکت‌ها دست‌نخورده');
  } finally { s3mem.list = realList; }
});

/* ═════════════════ P0-D: rollback، قطع مهاجرت، پذیرش کور ممنوع ═════════════════ */
await check('FD1 (P0-D): قطعِ مهاجرت (syncUpgrade می‌شکند) مسیر duplicate را نمی‌بندد؛ دور بعد مهاجرت کامل می‌شود', async () => {
  clearBucket();
  const S = mkStore('fd1');
  const u1 = S.insert('users', { name: 'مدیر FD1', role: 'manager', active: true, username: 'mfd1', phone: '09120000013' });
  const op = { collection: 'announcements', type: 'put', base_version: 0, data: { title: 'یازده', body: 'متن', date: '2026-12-01' } };
  // رسیدِ قدیمیِ «هشِ کامل» (قالب pre-1.3.11: شامل at و id)
  const legacyOp = Object.assign({}, op, { uid: 'fd1-1', at: '2026-12-01T10:00:00Z', id: 31100 });
  S.syncMark('fd1-1', u1.id, { fingerprint: sync.fingerprint(legacyOp), ack: { ok: true } });
  // retry با همان at: باید duplicate بدهد؛ اما syncUpgrade عمداً می‌شکند (قطع)
  const realUpgrade = S.syncUpgrade;
  let threw = false;
  S.syncUpgrade = () => { threw = true; throw new Error('migration_cut_injected'); };
  let r1;
  try { r1 = sync.push(S, { user: S.get('users', u1.id), role: 'manager' }, { ops: [Object.assign({}, op, { uid: 'fd1-1', at: '2026-12-01T10:00:00Z', id: 31100 })] }, { outbox: true }); }
  finally { S.syncUpgrade = realUpgrade; }
  assert.strictEqual((r1.applied || []).filter(x => x.duplicate).length, 1, 'قطعِ مهاجرت duplicate را نمی‌بندد: ' + JSON.stringify(r1).slice(0, 200));
  assert.ok(threw, 'تزریق واقعاً اجرا شد');
  // دور بعد: مهاجرت به v2 کامل می‌شود
  sync.push(S, { user: S.get('users', u1.id), role: 'manager' }, { ops: [Object.assign({}, op, { uid: 'fd1-1', at: '2026-12-01T10:00:00Z', id: 31100 })] }, { outbox: true });
  const rec = JSON.parse(S.db.prepare("SELECT result FROM sync_log WHERE uid='fd1-1'").get().result);
  assert.ok(rec.fingerprint && Number(rec.fingerprint.v) === 2, 'مهاجرت idempotent و کامل: ' + JSON.stringify(rec).slice(0, 160));
});
await check('FD2 (P0-D): سازگاری رو-به-عقب — رسیدِ v2 با خوانندهٔ قالب ۱.۳.۱۱ (JSON.parse(result).ack) سالم می‌ماند', async () => {
  const S = mkStore('fd2');
  const u1 = S.insert('users', { name: 'مدیر FD2', role: 'manager', active: true, username: 'mfd2', phone: '09120000014' });
  sync.push(S, { user: S.get('users', u1.id), role: 'manager' }, { ops: [{ uid: 'fd2-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'دوازده', body: 'متن', date: '2026-12-01' } }] }, { outbox: true });
  const rec = JSON.parse(S.db.prepare("SELECT result FROM sync_log WHERE uid='fd2-1'").get().result);
  // کد ۱.۳.۱۱ فقط .ack را می‌خواند — حضور ack = سازگاری رو-به-عقب
  /* ack = {id, version} — خوانندهٔ ۱.۳.۱۱ فقط .ack را می‌خواند */
  assert.ok(rec.ack && rec.ack.id != null, 'ack برای خوانندهٔ قدیمی دست‌نخورده: ' + JSON.stringify(rec).slice(0, 160));
  assert.ok(rec.fingerprint && Number(rec.fingerprint.v) === 2, 'و نشان v2 برای خوانندهٔ نو');
});
await check('FD3 (P0-D): ردِ mismatch هرگز رکوردی با UID تازه نمی‌سازد — سرور هیچ‌گاه UID جایگزین اختراع نمی‌کند', async () => {
  const S = mkStore('fd3');
  const u1 = S.insert('users', { name: 'مدیر FD3', role: 'manager', active: true, username: 'mfd3', phone: '09120000015' });
  const actor3 = { user: S.get('users', u1.id), role: 'manager' };
  sync.push(S, actor3, { ops: [{ uid: 'fd3-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'سیزده', body: 'الف', date: '2026-12-01' } }] }, { outbox: true });
  const before = S.db.prepare("SELECT COUNT(*) n FROM sync_log").get().n;
  const r = sync.push(S, actor3, { ops: [{ uid: 'fd3-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'سیزده', body: 'ب', date: '2026-12-01' } }] }, { outbox: true });
  assert.strictEqual((r.rejected || []).filter(x => x.error === 'uid_payload_mismatch').length, 1, 'ردِ صریح: ' + JSON.stringify(r).slice(0, 200));
  assert.strictEqual(S.db.prepare("SELECT COUNT(*) n FROM sync_log").get().n, before, 'هیچ رسید/UID تازه‌ای اختراع نشد');
  const rec = JSON.parse(S.db.prepare("SELECT result FROM sync_log WHERE uid='fd3-1'").get().result);
  assert.ok(rec.fingerprint.fp === sync.uidFingerprint({ uid: 'fd3-1', collection: 'announcements', type: 'put', base_version: 0, data: { title: 'سیزده', body: 'الف', date: '2026-12-01' } }), 'رسیدِ اصلی به محتوای اول قفل می‌ماند');
});

const rowsOfCheck = null;

})().then(() => {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* */ }
  console.log(fails.length ? 'P0PROBE-RED total=' + total + ' fail=' + fails.length + ' (' + fails.join(' | ') + ')' : 'P0PROBE-OK total=' + total + ' fail=0');
  process.exit(fails.length ? 1 : 0);
}).catch(e => { console.log('P0PROBE-FATAL — ' + ((e && e.stack) || e)); process.exit(2); });
