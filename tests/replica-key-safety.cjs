'use strict';
// Synthetic data only: encrypted backups must never be uploaded with a transient or replaced key.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const mod = require('../server/replica-push.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-replica-key-safe-'));
const childCode = `const m=require(process.argv[1]);try{console.log(m.loadOrCreateReplicaKey(process.argv[2]).fingerprint)}catch(e){console.error(e.message);process.exitCode=1}`;
const launch = dir => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, ['-e', childCode, require.resolve('../server/replica-push.js'), dir], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = ''; p.stdout.on('data', c => out += c); p.stderr.on('data', c => err += c);
  p.on('error', reject); p.on('close', code => code === 0 ? resolve(out.trim()) : reject(new Error(err)));
});
(async () => {
  const bad = path.join(tmp, 'corrupt'); fs.mkdirSync(bad);
  const badKey = path.join(bad, 'replica-key.json'); fs.writeFileSync(badKey, '{not valid json');
  assert.throws(() => mod.loadOrCreateReplicaKey(bad), 'corrupt existing keys must fail closed');
  assert.equal(fs.readFileSync(badKey, 'utf8'), '{not valid json', 'invalid existing key must not be overwritten');
  const blocked = path.join(tmp, 'not-a-dir'); fs.writeFileSync(blocked, 'x');
  assert.throws(() => mod.loadOrCreateReplicaKey(blocked), 'unwritable key location must not produce a transient key');
  process.env.PAYESH_REPLICA_ENDPOINT = 'https://s3.example.invalid';
  process.env.PAYESH_REPLICA_BUCKET = 'synthetic';
  process.env.PAYESH_REPLICA_ACCESS_KEY = 'synthetic-key';
  process.env.PAYESH_REPLICA_SECRET = 'synthetic-secret';
  let calls = 0; mod.setFetch(async () => { calls++; throw new Error('unexpected network'); });
  const daily = path.join(tmp, 'daily'); fs.mkdirSync(daily);
  fs.writeFileSync(path.join(daily, 'payesh-2026-12-02.json'), '{"synthetic":true}');
  const store = { getMeta() { return null; }, setMeta() {}, get() { return null; } };
  const result = await mod.pushLatest({store, dataDir: blocked, dailyDir: daily, instance: 'test'});
  assert.equal(result.error, 'key_failed', 'upload must fail before network when key cannot be persisted');
  assert.equal(calls, 0, 'no remote object may be overwritten without a recoverable key');
  // A lost key must never overwrite an existing recoverable off-site object,
  // even if local status metadata has been lost as well.
  const remoteDir = path.join(tmp, 'remote-existing'); fs.mkdirSync(remoteDir);
  const original = mod.loadOrCreateReplicaKey(remoteDir);
  const oldEnvelope = mod.encryptEnvelope(Buffer.from('recoverable backup'), original.key, { instance: 'test', day: '2026-12-01' }).toString('utf8');
  fs.unlinkSync(path.join(remoteDir, 'replica-key.json'));
  let remotePuts = 0;
  mod.setFetch(async (_url, opts) => {
    if (opts.method === 'PUT') remotePuts++;
    return {ok: true, status: 200, text: async () => oldEnvelope, headers: {get: () => '"original-etag"'}};
  });
  const lost = await mod.pushLatest({store, dataDir: remoteDir, dailyDir: daily, instance: 'test', force: true, log() {}});
  assert.equal(lost.ok, false, 'missing key must not permit replacement');
  assert.equal(remotePuts, 0, 'existing backup must never be overwritten with a new key');
  assert.equal(mod.decryptEnvelope(Buffer.from(oldEnvelope), original.key).plain.toString(), 'recoverable backup');
  // Losing latest.json does not make an older daily backup disposable.
  const lostDailyDir = path.join(tmp, 'lost-daily'); fs.mkdirSync(lostDailyDir);
  const lostDailyOriginal = mod.loadOrCreateReplicaKey(lostDailyDir);
  const preservedDaily = mod.encryptEnvelope(Buffer.from('old daily backup'), lostDailyOriginal.key, {instance:'test', day:'2026-12-02'}).toString('utf8');
  fs.unlinkSync(path.join(lostDailyDir, 'replica-key.json'));
  let lostDailyPuts = 0;
  mod.setFetch(async (url, opts) => {
    if (opts.method === 'PUT') { lostDailyPuts++; return {ok:true,status:200,text:async()=>'',headers:{get:()=>null}}; }
    if (new URL(url).pathname.endsWith('/latest.json')) return {ok:false,status:404,text:async()=>'<Error><Code>NoSuchKey</Code></Error>',headers:{get:()=>null}};
    return {ok:true,status:200,text:async()=>preservedDaily,headers:{get:()=> '"old-daily"'}};
  });
  const lostDaily = await mod.pushLatest({store, dataDir:lostDailyDir, dailyDir:daily, instance:'test', force:true, log(){}});
  assert.equal(lostDaily.ok, false, 'old daily encrypted under a missing key must be preserved');
  assert.equal(lostDailyPuts, 0, 'must reject before any remote writes');
  assert.equal(mod.decryptEnvelope(Buffer.from(preservedDaily), lostDailyOriginal.key).plain.toString(), 'old daily backup');
  // Exercise create, authenticated replacement, conditional-write races and
  // ambiguous errors against a synthetic S3 bucket (no external network).
  const casDir = path.join(tmp, 'cas'); fs.mkdirSync(casDir);
  let latest = null, etag = null, dailyRemote = null, dailyEtag = null, putCount = 0, mode = 'ok';
  const res = (status, text, tag) => ({ok: status >= 200 && status < 300, status, text: async () => text, headers: {get: name => name.toLowerCase() === 'etag' ? tag : null}});
  mod.setFetch(async (url, opts) => {
    const key = decodeURIComponent(new URL(url).pathname);
    if (opts.method === 'GET') {
      if (mode === 'denied') return res(403, '<Error><Code>AccessDenied</Code></Error>');
      if (mode === 'bucket-missing') return res(404, '<Error><Code>NoSuchBucket</Code></Error>');
      const isDaily = key.includes('/daily/');
      const value = isDaily ? dailyRemote : latest;
      const tag = isDaily ? dailyEtag : etag;
      if (value === null) return res(404, '<Error><Code>NoSuchKey</Code></Error>');
      return res(200, value, mode === 'no-etag' ? null : tag);
    }
    if (opts.method === 'PUT') {
      putCount++;
      if (key.endsWith('/latest.json') || key.includes('/daily/')) {
        const isDaily = key.includes('/daily/');
        if (!isDaily && mode === 'race') { latest = 'external-change'; etag = '"other"'; }
        const headers = Object.fromEntries(Object.entries(opts.headers).map(([k,v]) => [k.toLowerCase(),v]));
        const current = isDaily ? dailyRemote : latest;
        const tag = isDaily ? dailyEtag : etag;
        if ((headers['if-none-match'] === '*' && current !== null) || (headers['if-match'] && headers['if-match'] !== tag)) {
          return res(412, '<Error><Code>PreconditionFailed</Code></Error>');
        }
        if (isDaily) { dailyRemote = String(opts.body); dailyEtag = '"daily-' + putCount + '"'; }
        else { latest = String(opts.body); etag = '"version-' + putCount + '"'; }
      }
      return res(200, '');
    }
    throw new Error('unexpected method');
  });
  const opts = {store, dataDir: casDir, dailyDir: daily, instance:'cas', force:true, log() {}};
  assert.equal((await mod.pushLatest(opts)).ok, true, 'new remote key uses conditional create');
  assert.equal((await mod.pushLatest(opts)).ok, true, 'matching key and etag allow replacement');
  let before = putCount; mode = 'no-etag';
  assert.equal((await mod.pushLatest(opts)).error, 'remote_etag_missing'); assert.equal(putCount, before);
  mode = 'denied'; assert.equal((await mod.pushLatest(opts)).ok, false); assert.equal(putCount, before);
  mode = 'bucket-missing'; assert.equal((await mod.pushLatest(opts)).ok, false); assert.equal(putCount, before);
  mode = 'race'; assert.equal((await mod.pushLatest(opts)).ok, false); assert.equal(latest, 'external-change', 'failed conditional write must preserve concurrent object');
  // Failure to durably publish the directory entry must remain fail-closed on retries.
  const unsynced = path.join(tmp, 'unsynced'); fs.mkdirSync(unsynced);
  const originalFsync = fs.fsyncSync;
  try {
    fs.fsyncSync = fd => { if (fs.fstatSync(fd).isDirectory()) { const e = new Error('synthetic dir sync failure'); e.code = 'EIO'; throw e; } return originalFsync(fd); };
    assert.throws(() => mod.loadOrCreateReplicaKey(unsynced), /sync failure/);
    assert.throws(() => mod.loadOrCreateReplicaKey(unsynced), /sync failure/, 'a retry must not treat an unsynced link as durable');
    const exported = mod.exportKey(unsynced);
    const savedEnvelope = mod.encryptEnvelope(Buffer.from('restore still works'), Buffer.from(exported.key, 'base64'), {instance:'restore', day:'2026-12-01'}).toString('utf8');
    mod.setFetch(async () => res(200, savedEnvelope, '"read-only"'));
    const restored = await mod.downloadLatest({dataDir: unsynced, instance:'restore'});
    assert.equal(restored.ok, true, 'read-only recovery must work even when directory sync is unavailable');
    assert.equal(restored.buffer.toString(), 'restore still works');
    const absent = path.join(tmp, 'no-restore-key'); fs.mkdirSync(absent);
    assert.equal((await mod.downloadLatest({dataDir: absent, instance:'restore'})).error, 'key_failed');
    assert.equal(fs.existsSync(path.join(absent, 'replica-key.json')), false, 'restore must not generate a replacement key');
  } finally { fs.fsyncSync = originalFsync; }
  const shared = path.join(tmp, 'race'); fs.mkdirSync(shared);
  const fp = await Promise.all(Array.from({length: 12}, () => launch(shared)));
  assert.equal(new Set(fp).size, 1, 'all concurrent writers must use the same persisted key');
  assert.equal(mod.loadOrCreateReplicaKey(shared).fingerprint, fp[0], 'persisted key must match every process');
  console.log('REPLICA-KEY-SAFETY-OK corruption persistence concurrency');
})().catch(e => { console.error(e.stack); process.exitCode = 1; }).finally(() => fs.rmSync(tmp, {recursive: true, force: true}));
