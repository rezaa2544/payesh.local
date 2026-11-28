// Rows 205-211 — distributed processing: contract v2, catalog, school token,
// executor kill/resume, adaptive polling, queue status, stub e2e.
// Final line: HELPER-DP-211-OK checks=N | HELPER-DP-211-FAIL failures=N
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const ROOT = path.join(__dirname, '..');
const hj = require(path.join(ROOT, 'server', 'helper-jobs.js'));
const v2 = require(path.join(ROOT, 'server', 'helper-v2.js'));
const executor = require(path.join(ROOT, 'server', 'helper-executor.js'));
const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
const { startStub } = require('./lib/s3-stub');

let checks = 0; const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n')[0]); }
}

(async () => {
  const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/cloud/contracts/helper-jobs-vectors-v2.json'), 'utf8'));

  await check('DP-205 vectors: presence/job defaults + seal v2 roundtrip', async () => {
    const pr = v2.normalizePresence(V.cases.presence_v2.plain);
    assert.strictEqual(pr.cls, 'cloudflare'); assert.deepStrictEqual(pr.caps, ['endpoint.check', 'storage.usage']);
    assert.strictEqual(v2.normalizePresence({ v: 1, kinds: ['storage.usage'] }).cls, 'owner');
    const env = hj.seal(V.secret, hj.K.request, 1000, JSON.stringify(V.cases.job_priority.plain));
    assert.strictEqual(hj.open(V.secret, hj.K.request, env).plain.priority, 'high');
    const old = hj.seal(V.secret, hj.K.request, 1000, JSON.stringify({ v: 1, job_id: 'x' }));
    assert.strictEqual(hj.open(V.secret, hj.K.request, old).plain.v, 1);
  });

  await check('DP-208 catalog + canLease data classes', async () => {
    const cf = { cls: 'cloudflare', caps: ['report.aggregate'], kinds: [] };
    const job = { kind: 'report.aggregate', data_class: 'school-content', school_id: 'school-01' };
    assert.strictEqual(v2.canLease(cf, job), false);
    assert.strictEqual(v2.canLease({ cls: 'actions', caps: ['report.aggregate'], kinds: [] }, job), false);
    assert.strictEqual(v2.canLease({ cls: 'school', school_id: 'school-02', caps: ['report.aggregate'], kinds: [] }, job), false);
    assert.strictEqual(v2.canLease({ cls: 'school', school_id: 'school-01', caps: ['report.aggregate'], kinds: [] }, job), true);
    assert.strictEqual(v2.canLease({ cls: 'owner', caps: ['report.aggregate'], kinds: [] }, job), true);
    assert.strictEqual(v2.catalogOf('endpoint.check').data_class, 'public');
  });

  await check('DP-209 school token: issue/verify/cross-school', async () => {
    const t = v2.schoolToken(V.secret, 'school-01');
    assert.strictEqual(t, V.school_token.token);
    assert.strictEqual(v2.verifySchoolToken(V.secret, t), 'school-01');
    assert.strictEqual(v2.verifySchoolToken(V.secret, 'school-02.' + t.split('.')[1]), null);
    assert.strictEqual(v2.verifySchoolToken('other', t), null);
  });

  await check('DP-209 revocation: revoked school token is rejected', async () => {
    const t = v2.schoolToken(V.secret, 'school-01');
    assert.strictEqual(v2.verifySchoolTokenEx(V.secret, t, []), 'school-01');
    assert.strictEqual(v2.verifySchoolTokenEx(V.secret, t, ['school-01']), null);
    assert.strictEqual(v2.verifySchoolTokenEx(V.secret, t, { 'school-01': 1 }), null);
    assert.strictEqual(v2.verifySchoolTokenEx(V.secret, t, ['school-02']), 'school-01');
  });

  await check('DP-205 pickExecutor prefers capable/fresh', async () => {
    const now = Date.now();
    const a = { helper_id: 'a', cls: 'owner', caps: ['storage.usage'], kinds: [], capacity: 1, at: now - 80000, online: true };
    const b = { helper_id: 'b', cls: 'cloudflare', caps: ['storage.usage'], kinds: [], capacity: 4, at: now, online: true };
    assert.strictEqual(v2.pickExecutor([a, b], { kind: 'storage.usage' }, now).helper_id, 'b');
    assert.strictEqual(v2.pickExecutor([a], { kind: 'nope' }, now), null);
  });

  await check('DP-210 adaptive polling backoff', async () => {
    assert.strictEqual(v2.nextPollDelay(0, { hasJob: true, baseMs: 1000 }), 1000);
    const d0 = v2.nextPollDelay(0, { baseMs: 1000, rand: () => 0.5 });
    const d3 = v2.nextPollDelay(3, { baseMs: 1000, rand: () => 0.5 });
    assert.ok(d3 > d0 * 4, d0 + ' -> ' + d3);
    assert.ok(v2.nextPollDelay(99, { baseMs: 1000, maxMs: 5000, rand: () => 0.5 }) <= 6000);
  });

  const S = await startStub({ accessKey: 'ak-dp', secret: 'sk-helper-1', bucket: 'payesh-madrese' });
  const cfg = s3mem.normalize(S.cfg);
  const clock = () => Date.now();
  S.poke('payesh/schools/a/1.bin', 'x'.repeat(10));
  try {
    await check('DP-211 e2e: actions executor leases + completes a real queue job', async () => {
      const me = { id: 'ac00000000000001', cls: 'actions', caps: hj.KINDS.slice(), capacity: 1 };
      await executor.writePresence(cfg, me, {});
      const list = await hj.helpersOnline(cfg);
      assert.ok(list.some(h => h.helper_id === me.id && h.cls === 'actions'));
      // enqueue directly (requester side)
      const t0 = Date.now(); const id = hj.newJobId(t0);
      await s3mem.put(cfg, cfg.prefix + hj.DIR.req + id + '.json', JSON.stringify(hj.seal(cfg.secret, hj.K.request, t0,
        JSON.stringify({ v: 2, job_id: id, kind: 'storage.usage', params: { prefix: 'payesh/' }, from: 'test', created_at: t0, deadline_at: t0 + 600000, priority: 'normal', data_class: 'internal', idempotency_key: id }))));
      const r = await executor.pollOnce(cfg, me, { maxJobs: 1, settleMs: 1, sleep: async () => {} });
      assert.strictEqual(r.done, 1);
      const res = hj.open(cfg.secret, hj.K.result, JSON.parse(await s3mem.get(cfg, cfg.prefix + hj.DIR.res + id + '.json'))).plain;
      assert.strictEqual(res.ok, true); assert.ok(res.result.objects >= 1);
      const qs = await hj.queueStatus(cfg);
      assert.ok(qs.done >= 1);
    });

    await check('DP-211 kill mid-job: expired lease is reclaimed, no double-apply', async () => {
      const t0 = Date.now(); const id = hj.newJobId(t0);
      await s3mem.put(cfg, cfg.prefix + hj.DIR.req + id + '.json', JSON.stringify(hj.seal(cfg.secret, hj.K.request, t0,
        JSON.stringify({ v: 1, job_id: id, kind: 'storage.usage', params: { prefix: 'payesh/' }, from: 'test', created_at: t0, deadline_at: t0 + 600000 }))));
      // dead executor holds an expired lease, no result
      await s3mem.put(cfg, cfg.prefix + hj.DIR.lease + id + '.json', JSON.stringify(hj.seal(cfg.secret, hj.K.lease, t0,
        JSON.stringify({ v: 1, job_id: id, helper_id: 'dead000000000001', token: '00', until: t0 - 1000 }))));
      const me = { id: 'cf00000000000001', cls: 'cloudflare', caps: hj.KINDS.slice(), capacity: 1 };
      const r1 = await executor.pollOnce(cfg, me, { maxJobs: 1, settleMs: 1, sleep: async () => {} });
      assert.strictEqual(r1.done, 1);
      const r2 = await executor.pollOnce(cfg, me, { maxJobs: 1, settleMs: 1, sleep: async () => {} });
      assert.strictEqual(r2.done, 0, 'second poll must not re-apply (result exists)');
    });

    await check('DP-211 no executor => local fallback still works (golden rule)', async () => {
      const r = await hj.runJob(cfg, 'storage.usage', {}, { busy: true, now: clock, sleep: async () => {}, policy: { v: 1, helpers: false, off: [], at: Date.now() } });
      assert.strictEqual(r.by, 'local'); assert.strictEqual(r.ok, true);
    });

    /* ردیف ۲۱۱ — کشتن واقعی پردازه: executor در پردازهٔ جدا کار را lease می‌کند و وسط اجرا SIGKILL می‌خورد */
    await check('DP-211 real SIGKILL mid-job: dead process holds lease, reclaimed after expiry, single result', async () => {
      const { spawn } = require('node:child_process');
      const t0 = Date.now(); const id = hj.newJobId(t0);
      await s3mem.put(cfg, cfg.prefix + hj.DIR.req + id + '.json', JSON.stringify(hj.seal(cfg.secret, hj.K.request, t0,
        JSON.stringify({ v: 2, job_id: id, kind: 'storage.usage', params: { prefix: 'payesh/' }, from: 'test', created_at: t0, deadline_at: t0 + 600000, priority: 'high', data_class: 'internal', idempotency_key: 'idem-' + id }))));
      const child = spawn(process.execPath, ['-e', `
        const ex = require(${JSON.stringify(path.join(ROOT, 'server', 'helper-executor.js'))});
        const s3mem = require(${JSON.stringify(path.join(ROOT, 'server', 's3mem.js'))});
        const cfg = s3mem.normalize(JSON.parse(process.env.DP_CFG));
        const me = { id: 'de00000000000211', cls: 'owner', caps: ['storage.usage'], capacity: 1 };
        ex.pollOnce(cfg, me, { maxJobs: 1, settleMs: 1, sleep: async () => {},
          runLocal: async () => { process.stdout.write('LEASED\\n'); await new Promise(() => {}); } });
      `], { env: Object.assign({}, process.env, { DP_CFG: JSON.stringify(S.cfg) }), stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('child never leased: ' + out)), 20000);
        child.stdout.on('data', (b) => { out += b; if (out.includes('LEASED')) { clearTimeout(to); resolve(); } });
        child.on('exit', (c) => { clearTimeout(to); reject(new Error('child exited early ' + c + ' ' + out)); });
      });
      child.removeAllListeners('exit');
      const gone = new Promise((r) => child.on('exit', (code, sig) => r(sig)));
      child.kill('SIGKILL');
      assert.strictEqual(await gone, 'SIGKILL');
      const leaseKey = cfg.prefix + hj.DIR.lease + id + '.json', resKey = cfg.prefix + hj.DIR.res + id + '.json';
      const held = hj.open(cfg.secret, hj.K.lease, JSON.parse(await s3mem.get(cfg, leaseKey))).plain;
      assert.strictEqual(held.helper_id, 'de00000000000211');
      let resBefore = null; try { resBefore = await s3mem.get(cfg, resKey); } catch (e) { resBefore = null; }
      assert.ok(!resBefore, 'killed executor must not have written a result');
      const me = { id: 'cf00000000000211', cls: 'cloudflare', caps: ['storage.usage'], capacity: 1 };
      const early = await executor.pollOnce(cfg, me, { maxJobs: 5, settleMs: 1, sleep: async () => {} });
      assert.strictEqual(early.claimed, 0, 'live lease must block others before expiry');
      let runs = 0;
      const later = () => Date.now() + executor.LEASE_MS + 1000;
      const r1 = await executor.pollOnce(cfg, me, { maxJobs: 5, now: later, settleMs: 1, sleep: async () => {},
        runLocal: (c, k, p, o) => { runs++; return hj.runLocal(c, k, p, o); } });
      assert.strictEqual(r1.done, 1); assert.strictEqual(runs, 1);
      const res = hj.open(cfg.secret, hj.K.result, JSON.parse(await s3mem.get(cfg, resKey))).plain;
      assert.strictEqual(res.helper_id, me.id); assert.strictEqual(res.ok, true); assert.strictEqual(res.idempotency_key, 'idem-' + id);
      const r2 = await executor.pollOnce(cfg, me, { maxJobs: 5, now: later, settleMs: 1, sleep: async () => {},
        runLocal: () => { runs++; return {}; } });
      assert.strictEqual(r2.done, 0); assert.strictEqual(runs, 1, 'finished job must never run again');
    });
  } finally { await S.close(); }

  /* ردیف ۲۱۱ — Worker کلادفلر (services/status-service/worker.js) روی XML با ترتیب واقعی S3/آروان
     (Key, LastModified, ETag, Size, StorageClass). پیش از این اصلاح، Worker روی صندوقچهٔ واقعی صف را خالی می‌دید. */
  await check('DP-206/211 Cloudflare Worker: real S3 list XML, Node<->WebCrypto boxes, expired lease reclaimed', async () => {
    const os = require('node:os');
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dp211-')), 'worker.mjs');
    fs.copyFileSync(path.join(ROOT, 'services', 'status-service', 'worker.js'), tmp);
    const worker = (await import(require('node:url').pathToFileURL(tmp).href)).default;
    const SECRET = 'sk-worker-211';
    const store = new Map();
    const xmlEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const u = new URL(input instanceof Request ? input.url : String(input));
      if (u.host !== 's3.test') return realFetch(input, init);
      const parts = u.pathname.split('/').slice(2).map(decodeURIComponent); const key = parts.join('/');
      const m = (init.method || 'GET').toUpperCase();
      if (m === 'GET' && u.searchParams.get('list-type') === '2') {
        const pre = u.searchParams.get('prefix') || '';
        const ks = [...store.keys()].filter((k) => k.startsWith(pre)).sort();
        const body = '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>b</Name><Prefix>' + xmlEsc(pre) + '</Prefix><KeyCount>' + ks.length + '</KeyCount><IsTruncated>false</IsTruncated>' +
          ks.map((k) => '<Contents><Key>' + xmlEsc(k) + '</Key><LastModified>2026-11-28T00:00:00.000Z</LastModified><ETag>&quot;x&quot;</ETag><Size>' + Buffer.byteLength(store.get(k)) + '</Size><StorageClass>STANDARD</StorageClass></Contents>').join('') + '</ListBucketResult>';
        return new Response(body, { status: 200 });
      }
      if (m === 'GET') return store.has(key) ? new Response(store.get(key), { status: 200 }) : new Response('', { status: 404 });
      if (m === 'PUT') { store.set(key, String(init.body || '')); return new Response('', { status: 200 }); }
      if (m === 'DELETE') { store.delete(key); return new Response('', { status: 204 }); }
      return new Response('', { status: 405 });
    };
    try {
      const env = { HELPER_S3_ENDPOINT: 'https://s3.test', HELPER_S3_BUCKET: 'b', HELPER_S3_ACCESS_KEY: 'ak', HELPER_S3_SECRET_KEY: 'sk', HELPER_BOX_SECRET: SECRET };
      const put = (k, kind, at, plain) => store.set(k, JSON.stringify(hj.seal(SECRET, kind, at, JSON.stringify(plain))));
      const t0 = Date.now();
      const idA = hj.newJobId(t0), idB = hj.newJobId(t0 + 1), idC = hj.newJobId(t0 + 2);
      put('payesh/jobs/req/' + idA + '.json', hj.K.request, t0, { v: 2, job_id: idA, kind: 'storage.usage', params: {}, from: 'test', created_at: t0, deadline_at: t0 + 600000, data_class: 'internal', idempotency_key: 'A' });
      put('payesh/jobs/req/' + idB + '.json', hj.K.request, t0, { v: 1, job_id: idB, kind: 'storage.usage', params: {}, from: 'test', created_at: t0, deadline_at: t0 + 600000 });
      put('payesh/jobs/lease/' + idB + '.json', hj.K.lease, t0, { v: 1, job_id: idB, helper_id: 'dead000000000001', token: '00', until: t0 - 1000 });
      put('payesh/jobs/req/' + idC + '.json', hj.K.request, t0, { v: 2, job_id: idC, kind: 'storage.usage', params: {}, from: 'test', created_at: t0, deadline_at: t0 + 600000, data_class: 'school-content', school_id: 'school-01' });
      store.set('payesh/schools/a&b/1.bin', 'x'.repeat(7));
      const st0 = await (await worker.fetch(new Request('https://w.test/api/status'), env)).json();
      assert.strictEqual(st0.helpers.queue.pending, 3, 'worker must see the real queue: ' + JSON.stringify(st0.helpers));
      const waits = [];
      await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
      const open = (k, kind) => hj.open(SECRET, kind, JSON.parse(store.get(k))).plain;
      const pres = open('payesh/helpers/cf00000000000001.json', hj.K.presence);
      assert.strictEqual(pres.cls, 'cloudflare'); assert.strictEqual(pres.poll_ms, 60000);
      const rA = open('payesh/jobs/res/' + idA + '.json', hj.K.result), rB = open('payesh/jobs/res/' + idB + '.json', hj.K.result);
      assert.strictEqual(rA.ok, true); assert.strictEqual(rA.helper_id, 'cf00000000000001'); assert.strictEqual(rA.idempotency_key, 'A');
      assert.ok(rA.result.objects >= 1 && rA.result.groups['schools'], JSON.stringify(rA.result));
      assert.strictEqual(rB.ok, true, 'expired lease of a dead executor is reclaimed');
      assert.ok(!store.has('payesh/jobs/res/' + idC + '.json'), 'school-content never leased by Cloudflare');
      const before = store.get('payesh/jobs/res/' + idA + '.json');
      const w2 = []; await worker.scheduled({}, env, { waitUntil: (p) => w2.push(p) }); await Promise.all(w2);
      assert.strictEqual(store.get('payesh/jobs/res/' + idA + '.json'), before, 'second tick must not re-apply');
    } finally { globalThis.fetch = realFetch; }
  });

  console.log(failures.length ? 'HELPER-DP-211-FAIL failures=' + failures.length : 'HELPER-DP-211-OK checks=' + checks);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL fatal — ' + (e && e.stack)); console.log('HELPER-DP-211-FAIL failures=1'); process.exit(1); });
