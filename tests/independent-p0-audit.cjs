'use strict';
/* ═══════════════════════════════════════════════════════════════════
   پروب مستقل P0 — کنترل‌های تازهٔ بیرون از آزمون‌های خودِ PR
   (helpersِ خودش؛ صندوقچهٔ واقعی HTTP، نه s3memِ جعلی)
     IND-1  رقابت دو پردازهٔ واقعی بر اجاره روی HTTP واقعی (نوشتن شرطی 412)
     IND-2  آشتی سرتاسری: submit→drain→پایگاه قدیمی‌تر→re-submit همان UID
     IND-3  قرنطینهٔ بیت‌به‌بیت از راه HTTP واقعی (بایت نامعتبر UTF-8)
     IND-4  راستی‌آزمایی مستقلِ کانال زنده (بدون کدِ کلکتور): دانلود
            SHA256SUMS + APK از GitHub و مقایسهٔ hash
   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning
         tests/independent-p0-audit.cjs
   ═══════════════════════════════════════════════════════════════════ */
const http = require('node:http');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');
const s3 = require(path.join(ROOT, 'server', 's3mem.js'));
const outbox = require(path.join(ROOT, 'server', 'outbox.js'));
const leader = require(path.join(ROOT, 'server', 'leader.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));

let passed = 0, failed = 0;
const okLine = n => { passed++; console.log('ok   ' + n); };
const failLine = (n, e) => { failed++; console.log('FAIL ' + n + ' — ' + e); };
async function check(name, fn) { try { await fn(); okLine(name); } catch (e) { failLine(name, (e && e.message) || e); } }

/* ── صندوقچهٔ HTTP واقعی با معنای شرطی کامل ─────────────────────────── */
function startBucket() {
  const objs = new Map(); let etagSeq = 1;
  const log = [];
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const key = decodeURIComponent(url.pathname.replace(/^\/bucket\/?/, ''));
    log.push(req.method + ' ' + key.slice(0, 60));
    const collect = cb => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => cb(Buffer.concat(ch))); };
    if (req.method === 'GET' && !key) {
      const prefix = url.searchParams.get('prefix') || '';
      const keys = [...objs.keys()].filter(k => k.startsWith(prefix)).sort();
      const xml = '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>' +
        keys.map(k => `<Contents><Key>${k}</Key><Size>${objs.get(k).data.length}</Size><ETag>&quot;${objs.get(k).etag}&quot;</ETag></Contents>`).join('') +
        '<IsTruncated>false</IsTruncated></ListBucketResult>';
      res.writeHead(200, { 'content-type': 'application/xml' }); res.end(xml); return;
    }
    if (req.method === 'PUT') return collect(body => {
      if (req.headers['if-none-match'] === '*' && objs.has(key)) {
        res.writeHead(412, { etag: '"' + objs.get(key).etag + '"' }); res.end(); return;
      }
      const cur = objs.get(key);
      if (req.headers['if-match'] && (!cur || '"' + cur.etag + '"' !== req.headers['if-match'])) {
        res.writeHead(412, { etag: cur ? '"' + cur.etag + '"' : '' }); res.end(); return;
      }
      const etag = 'e' + (etagSeq++);
      objs.set(key, { data: body, etag });
      res.writeHead(200, { etag: '"' + etag + '"' }); res.end();
    });
    if (req.method === 'GET') {
      const o = objs.get(key);
      if (!o) { res.writeHead(404); res.end('<Error><Code>NoSuchKey</Code></Error>'); return; }
      res.writeHead(200, { etag: '"' + o.etag + '"' }); res.end(o.data); return;
    }
    if (req.method === 'DELETE') { objs.delete(key); res.writeHead(204); res.end(); return; }
    res.writeHead(400); res.end();
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve({ srv, objs, port: srv.address().port, log })));
}

/* ── فرزند رقابت‌جو: acquire روی صندوقچهٔ واقعی، نتیجه در stdout ────── */
const CHILD_SRC = `
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const ROOT = process.argv[2];
const EP = process.argv[3];
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const s3 = require(path.join(ROOT, 'server', 's3mem.js'));
const leader = require(path.join(ROOT, 'server', 'leader.js'));
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-child-'));
  const st = openStore(path.join(dir, 'w.sqlite'));
  const cfg = { enabled: true, endpoint: EP, bucket: 'bucket', prefix: 'payesh/', secret: 's'.repeat(32), accessKey: 'a' };
  s3.ensureBucket = async () => cfg;
  s3.usingMeta = () => ({ get: () => cfg, clear() {} });
  const g = await leader.acquire(st, cfg);
  console.log('RESULT ' + JSON.stringify({ ok: !!g.ok, reason: g.reason || null, unfenced: g.unfenced === true, holder: g.leader ? g.leader.server_id : (g.holder || null) }));
})().catch(e => { console.log('RESULT ' + JSON.stringify({ ok: false, reason: 'crash:' + String(e && e.message || e).slice(0, 80) })); });
`;

const httpPut = (url, body) => fetch(url, { method: 'PUT', body }).then(r => { if (r.status >= 300) throw new Error('PUT ' + r.status); });
const httpGet = url => fetch(url).then(async r => { if (!r.ok) throw new Error('GET ' + r.status); return Buffer.from(await r.arrayBuffer()); });

function mkStore(dir, name, phone) {
  const st = openStore(path.join(dir, name + '.sqlite'));
  st.insert('users', { name: 'مدیر ' + name, role: 'manager', active: true, username: 'u' + name, phone });
  return st;
}
const cfgOf = ep => ({ enabled: true, endpoint: ep, bucket: 'bucket', prefix: 'payesh/', secret: 's'.repeat(32), accessKey: 'a' });
/* انقضای اجارهٔ دور قبل (صندوقچهٔ مشترک است) — مسیر خام باید bucket/ داشته باشد */
const burl = (ep, key) => ep + 'bucket/' + encodeURIComponent(key);
const expireLease = ep => httpPut(burl(ep, 'payesh/outbox/leader.json'),
  Buffer.from(JSON.stringify({ v: 1, server_id: 'expired-' + crypto.randomBytes(3).toString('hex'), acquired_at: Date.now() - 30 * 60000, heartbeat_at: Date.now() - 20 * 60000, ttl_ms: 600000, fenced: true })));

(async () => {
  const { srv, objs, port, log } = await startBucket();
  const EP = 'http://127.0.0.1:' + port + '/';
  const childFile = path.join(os.tmpdir(), 'ind-child-' + crypto.randomBytes(4).toString('hex') + '.cjs');
  fs.writeFileSync(childFile, CHILD_SRC);

  await check('IND-1 (P0-A): دو پردازهٔ واقعی روی HTTP واقعی — دقیقاً یک برندهٔ fenced', async () => {
    const run = () => new Promise(res => {
      const p = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', childFile, ROOT, EP], { stdio: ['ignore', 'pipe', 'ignore'] });
      let buf = ''; p.stdout.on('data', d => buf += d); p.on('close', () => res(buf));
    });
    const [a, b] = await Promise.all([run(), run()]);
    const ra = JSON.parse(String(a).split('RESULT ').pop().trim());
    const rb = JSON.parse(String(b).split('RESULT ').pop().trim());
    const winners = [ra, rb].filter(x => x.ok);
    if (winners.length !== 1) throw new Error('برنده‌ها: ' + JSON.stringify([ra, rb]).slice(0, 200));
    if (winners[0].unfenced !== false) throw new Error('برنده با CAS باید fenced باشد: ' + JSON.stringify(winners[0]));
    const loser = [ra, rb].find(x => !x.ok);
    if (!['lease_contended', 'lease_held', 'fencing_unavailable'].includes(loser.reason)) {
      throw new Error('علتِ بازندهٔ ناشناخته: ' + loser.reason);
    }
  });

  await check('IND-2 (P0-B): آشتی سرتاسری با HTTP واقعی — نشانِ سرور دیگر، اثر این‌جا', async () => {
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-a-'));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-b-'));
    const cfg = cfgOf(EP);
    s3.ensureBucket = async () => cfg; s3.usingMeta = () => ({ get: () => cfg, clear() {} });
    const A = mkStore(dirA, 'a', '09120000021');
    const B = mkStore(dirB, 'b', '09120000022');
    const item = { uid: 'ind-2-1', op: { collection: 'announcements', type: 'put', base_version: 0, data: { title: 'مستقل', body: 'متن', date: '2026-12-09' } } };
    await expireLease(EP);
    const sr = await outbox.submit(A, { user: A.get('users', 1), device: 'dev-ind', items: [item] });
    const dA = await outbox.drain(A);
    if (dA.applied !== 1) {
      const keys = [...objs.keys()].filter(k => k.startsWith('payesh/outbox/pending/'));
      throw new Error('A اعمال نکرد: ' + JSON.stringify(dA).slice(0, 140) + ' | submit=' + JSON.stringify(sr).slice(0, 140) + ' | pendingKeys=' + JSON.stringify(keys).slice(0, 200));
    }
    /* B مثل restore قدیمی‌تر: نه رکورد نه رسید؛ همان UID دوباره منتشر می‌شود */
    await expireLease(EP); /* اجارهٔ تازهٔ A — B باید بگیرد */
    await outbox.mirror(B, { user: B.get('users', 1), role: 'manager', device: null },
      [{ uid: item.uid, collection: 'announcements', type: 'put', base_version: 0, data: item.op.data }], { device_id: 'dev-ind' });
    const dB = await outbox.drain(B);
    if (dB.applied !== 1 || (dB.reconciled || 0) < 1) throw new Error('آشتی نشد: ' + JSON.stringify(dB).slice(0, 180));
    const rowsB = B.db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection='announcements' AND deleted_at IS NULL").get().c;
    if (rowsB !== 1) throw new Error('رکورد B: ' + rowsB);
    /* دور بعد: بدون اعمال دوباره (اجارهٔ B تازه است — reuse مجاز) */
    const dAgain = await outbox.drain(B);
    if ((dAgain.applied || 0) !== 0) throw new Error('اعمال دوباره: ' + JSON.stringify(dAgain).slice(0, 140));
  });

  await check('IND-3 (P0-C): بایت نامعتبر UTF-8 از HTTP واقعی ⇒ قرنطینهٔ بیت‌به‌بیت', async () => {
    const bad = Buffer.concat([
      Buffer.from('{"v":2,"items":[{"uid":"ind-3-1",', 'utf8'),
      Buffer.from([0xFF, 0xFE, 0xC3, 0x28, 0x00]),
      Buffer.from('}]}', 'utf8'),
    ]);
    await httpPut(burl(EP, 'payesh/outbox/pending/device-ind3-x.json'), bad);
    const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-c-'));
    const cfg = cfgOf(EP);
    s3.ensureBucket = async () => cfg; s3.usingMeta = () => ({ get: () => cfg, clear() {} });
    const C = mkStore(dirC, 'c', '09120000023');
    await expireLease(EP);
    const dC = await outbox.drain(C);
    /* قرارداد (هم‌خوان پروب پایلوت): پاکت ناخوانا = قرنطینه + شمارش؛
       خودِ drain سبز می‌ماند (دسته پردازش شد) — ok:true با unreadable/rejected */
    if ((dC.unreadable || 0) < 1 || dC.rejected < 1 || dC.ok !== true) throw new Error('قرنطینه اعلام نشد: ' + JSON.stringify(dC).slice(0, 140));
    const qk = [...objs.keys()].find(k => k.includes('outbox/quarantine/'));
    if (!qk) throw new Error('فایل قرنطینه نبود');
    const qb = await httpGet(burl(EP, qk));
    const q = JSON.parse(qb.toString('utf8'));
    if (Buffer.compare(Buffer.from(q.raw_b64, 'base64'), bad) !== 0) throw new Error('بایت بازنیافتنی نابرابر');
  });

  await check('IND-4 (P0-E): راستی‌آزمایی مستقلِ کانال زنده — بدون کدِ کلکتور', async () => {
    /* fetch با یک بار تلاشِ مجازِ دوباره (خطای گذرای شبکه = شکست قطعی نیست) */
    const f = async (u) => { try { return await fetch(u); } catch (e) { return await fetch(u); } };
    for (const [tag, apk] of [['native-continuous', 'payesh-native.apk'], ['owner-continuous', 'payesh-owner.apk']]) {
      const base = 'https://github.com/rezaa2544/payesh.local/releases/download/' + tag + '/';
      const sumsTxt = await (await f(base + 'SHA256SUMS')).text();
      const row = sumsTxt.split(/\r?\n/).find(l => l.trim().endsWith(apk));
      if (!row) throw new Error(tag + ': سطر ' + apk + ' در SHA256SUMS نبود');
      const claimed = row.trim().split(/\s{2,}/)[0].toLowerCase();
      const apkBytes = Buffer.from(await (await f(base + apk)).arrayBuffer());
      const real = crypto.createHash('sha256').update(apkBytes).digest('hex');
      if (real !== claimed) throw new Error(tag + ': hash مستقل ' + real.slice(0, 16) + '… ≠ اعلامی ' + claimed.slice(0, 16) + '…');
      console.log('     ' + tag + ': ' + apk + ' (' + apkBytes.length + ' بایت) hash مستقل MATCH');
    }
  });

  /* ── یافته‌های بازبینی مستقل (مدل دوم) — بازتولید و اثباتِ رفع ── */
  await check('IND-5 (P1-1): شکست آشتیِ تغییر رمز — پاکت آزاد نمی‌شود و ok:false صریح است', async () => {
    const dirP = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-p-'));
    const cfg = cfgOf(EP);
    s3.ensureBucket = async () => cfg; s3.usingMeta = () => ({ get: () => cfg, clear() {} });
    const P = mkStore(dirP, 'p', '09120000024');
    /* نشان done «applied» می‌سازیم ولی رسیدِ محلی نیست (شبیه‌سازی restore قدیمی‌تر) */
    const uid = 'ind-5-pw-1';
    await httpPut(burl(EP, 'payesh/outbox/done/' + uid + '.json'), Buffer.from(JSON.stringify({ uid, status: 'applied', at: 1 })));
    await outbox.mirror(P, { user: P.get('users', 1), role: 'manager', device: null },
      [{ uid, collection: 'users', type: 'put', id: 1, base_version: 0, data: { __password_verifier: 'v'.repeat(64) } }], { device_id: 'dev-ind' });
    await expireLease(EP);
    /* با اولین withWriteTx دست‌خورده، آشتی تغییر رمز باید شکست صریح بدهد */
    const origTx = P.withWriteTx.bind(P);
    P.withWriteTx = () => { throw new Error('forced-tx-failure'); };
    const d1 = await outbox.drain(P);
    P.withWriteTx = origTx;
    if (d1.ok !== false || (d1.reconcile_failed || 0) < 1) throw new Error('شکست آشتی رمز بلعیده شد: ' + JSON.stringify(d1).slice(0, 160));
    const pendingLeft = [...objs.keys()].filter(k => k.startsWith('payesh/outbox/pending/'));
    if (pendingLeft.length < 1) throw new Error('پاکت آزاد شد — اثر تغییر رمز برای همیشه گم می‌شد');
    /* دور بعد با tx سالم: آشتی باید موفق شود (پاکت حفظ‌شده = اثر از دست نرفته) */
    const d2 = await outbox.drain(P);
    if (d2.applied !== 1) throw new Error('دور دوم اعمال نکرد: ' + JSON.stringify(d2).slice(0, 160));
  });

  await check('IND-6 (P1-2): آشتیِ تعارض‌دار تکراری — سقف تلاش: هر دور ردیف تعارض نو نمی‌سازد', async () => {
    const dirQ = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-q-'));
    const cfg = cfgOf(EP);
    s3.ensureBucket = async () => cfg; s3.usingMeta = () => ({ get: () => cfg, clear() {} });
    const Q = mkStore(dirQ, 'q', '09120000025');
    const row = Q.insert('announcements', { title: 'نسخهٔ سرور', body: 'متن', date: '2026-12-09' });
    const uid = 'ind-6-conflict-1';
    await httpPut(burl(EP, 'payesh/outbox/done/' + uid + '.json'), Buffer.from(JSON.stringify({ uid, status: 'applied', at: 1 })));
    await outbox.mirror(Q, { user: Q.get('users', 1), role: 'manager', device: null },
      [{ uid, collection: 'announcements', type: 'put', id: row.id, base_version: 999999, data: { title: 'نسخهٔ کهنه' } }], { device_id: 'dev-ind' });
    const conflictsAfter = () => Q.all('conflicts', {}).filter(c => c.status === 'needs_review').length;
    const drains = [];
    for (let i = 0; i < 5; i++) { await expireLease(EP); drains.push(await outbox.drain(Q)); }
    /* قرارداد اصلاح‌شده (بازبینی مستقل P1-2): سقف تلاش آشتی = ۳ —
       پس از آن هر دور «بدون push جدید» است؛ ردیف تعارض بیش از سقف نمی‌سازد
       (رفتار پیشین: یکی در هر دور = ۵ ردیف و رشد بی‌کران) و ok:false صادقانه
       می‌ماند تا تصمیم انسانی در ردیف تعارض. */
    const nConf = conflictsAfter();
    if (nConf !== 3) throw new Error('ردیف تعارض: ' + nConf + ' (انتظار ۳ = سقف تلاش، نه ۵ = بی‌کران)');
    if (!drains.every(d => d.ok === false)) throw new Error('ok باید false بماند: ' + JSON.stringify(drains.map(d => d.ok)));
    if ((drains[drains.length - 1].reconcile_exhausted || 0) < 1) throw new Error('سقف تلاش اعلام نشد: ' + JSON.stringify(drains[drains.length - 1]).slice(0, 160));
  });

  srv.close();
  fs.rmSync(childFile, { force: true });
  console.log(`INDP0-AUDIT total=${passed + failed} fail=${failed}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
