import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { CHANNELS, REQUIRED_LOG_MARKERS, sha, validateManifest, validateStage, publish, compareVersions, safeFile, GitHub, activeWorkflows, assertAgentOnlyPublisher } from '../tools/release/agent-release.mjs';
import { commandSpec, agentSpawn } from '../tools/release/process.mjs';
import { allLinks } from '../tools/release/downloads.mjs';
import { synchronize, ROOT } from '../tools/release/sync-version.mjs';
// Tiny stored synthetic ZIP, for the existing repository ZIP reader (no external tools).
function zip(name, data) {
  const n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(c.length + n.length, 12); e.writeUInt32LE(h.length + n.length + data.length, 16);
  return Buffer.concat([h, n, data, c, n, e]);
}
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-release-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = { schema: 'payesh-agent-release/1', commit: 'a'.repeat(40), version: '1.3.2', build: 10000, tests: {} };
  const put = (p, b) => { const full = path.join(dir, p); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, b); return full; };
  const js = (p, obj) => put(p, JSON.stringify(obj));
  const bind = (target, paths) => {
    const log = `logs/${target}.txt`; put(log, 'Synthetic test receipt; not production evidence.\n' + (REQUIRED_LOG_MARKERS[target] || []).join('\n'));
    r.tests[target] = { commit: r.commit, version: r.version, build: r.build, exit_code: 0, command: 'synthetic unit fixture', log, log_sha256: sha(fs.readFileSync(path.join(dir, log))), artifacts: Object.fromEntries(paths.map(p => [p, sha(fs.readFileSync(path.join(dir, p)))])) };
  };
  for (const c of CHANNELS) {
    const data = Buffer.from('Synthetic ' + c.exe), gz = zlib.gzipSync(data), hash = sha(data);
    put(`${c.id}-files/${hash}.gz`, gz);
    const m = { schema: c.id.startsWith('app') ? 'payesh-app-update/1' : 'payesh-owner-update/1', version: r.version, commit: r.commit, build: r.build, files: [{ path: c.exe, sha256: hash, size: data.length, gz_size: gz.length }] };
    put(`${c.tag}/${c.zip}`, zip(c.exe, data)); put(`${c.tag}/${c.setup}`, 'Synthetic installer');
    const target = { app: 'school-windows64', owner: 'owner-windows64', app32: 'school-windows32', owner32: 'owner-windows32' }[c.id];
    bind(target, [`${c.tag}/${c.zip}`, `${c.tag}/${c.setup}`]);
    if (c.apk) { const apk = Buffer.from('Synthetic APK'); put(`${c.tag}/${c.apk}`, apk); m.android = { sha256: sha(apk), size: apk.length }; bind(c.id === 'app' ? 'school-android' : 'owner-android', [`${c.tag}/${c.apk}`]); }
    js(`${c.tag}/${c.id}-update.json`, m);
    if (c.status) js(`${c.tag}/${c.status}`, { version: r.version, commit: r.commit, run_number: r.build });
  }
  put('school-server-continuous/payesh-data-service-setup.exe', 'Synthetic data service'); put('continuous/payesh-cloud.zip', 'Synthetic cloud');
  js('continuous/manifest.json', { version: r.version, commit: r.commit, build: r.build });
  bind('server', ['school-server-continuous/payesh-data-service-setup.exe', 'continuous/payesh-cloud.zip']);
  js('web/version.json', { version: r.version, build_number: r.build, commit: r.commit }); put('web/index.html', 'Synthetic web'); bind('web', ['web/version.json', 'web/index.html']);
  js('release.json', r);
  for (const tag of ['native-continuous', 'owner-continuous', 'win32-continuous', 'continuous', 'school-server-continuous']) {
    const lines = fs.readdirSync(path.join(dir, tag)).sort().map(n => `${sha(fs.readFileSync(path.join(dir, tag, n)))}  ${n}`); put(`${tag}/SHA256SUMS`, lines.join('\n') + '\n');
  }
  return { dir, r, put, js };
}
test('complete synthetic multi-platform stage passes structural gates', t => { const { dir } = fixture(t); assert.ok(validateStage(dir, { gates: false }).uploads.length > 20); });
for (const [name, rel] of [ ['owner32 manifest', 'win32-continuous/owner32-update.json'], ['server installer', 'school-server-continuous/payesh-data-service-setup.exe'], ['cloud bundle', 'continuous/payesh-cloud.zip'], ['APK', 'native-continuous/payesh-native.apk'], ['web identity', 'web/version.json'], ['checksums', 'owner-continuous/SHA256SUMS'] ]) {
  test(`missing ${name} blocks the entire stage`, t => { const f = fixture(t); fs.unlinkSync(path.join(f.dir, rel)); assert.throws(() => validateStage(f.dir, { gates: false })); });
}
test('test receipt missing or stale is rejected', t => { const f = fixture(t); delete f.r.tests['school-windows64']; f.js('release.json', f.r); assert.throws(() => validateStage(f.dir, { gates: false }), /receipt/); });
test('modified tested installer is rejected', t => { const f = fixture(t); f.put('native-continuous/payesh-native-setup.exe', 'changed'); assert.throws(() => validateStage(f.dir, { gates: false }), /changed/); });
test('modified test log is rejected', t => { const f = fixture(t); f.put('logs/web.txt', 'changed'); assert.throws(() => validateStage(f.dir, { gates: false }), /log hash/); });
test('missing installed-app gate marker is rejected even when log hash matches', t => { const f = fixture(t); f.put('logs/school-windows64.txt', 'not a real install test'); f.r.tests['school-windows64'].log_sha256 = sha(Buffer.from('not a real install test')); f.js('release.json', f.r); assert.throws(() => validateStage(f.dir, { gates: false }), /Missing real test marker/); });
test('corrupt blob is rejected', t => { const f = fixture(t); const folder = path.join(f.dir, 'app-files'); fs.writeFileSync(path.join(folder, fs.readdirSync(folder)[0]), 'bad'); assert.throws(() => validateStage(f.dir, { gates: false })); });
test('all web assets must be bound to the tested tree', t => { const f = fixture(t); f.put('web/extra.js', 'untested'); assert.throws(() => validateStage(f.dir, { gates: false }), /Web file not tested/); });
test('low and Android-overflow build numbers are rejected', t => { const f = fixture(t); for (const build of [0, 386, 2100000000]) { f.r.build = build; f.js('release.json', f.r); assert.throws(() => validateStage(f.dir, { gates: false }), /Android-safe/); } });
test('symlink and parent escape are rejected', t => { const f = fixture(t); assert.throws(() => safeFile(f.dir, '../escape')); fs.symlinkSync('/etc/passwd', path.join(f.dir, 'link')); assert.throws(() => safeFile(f.dir, 'link'), /Unsafe/); });
test('version ordering is numeric, not lexical', () => { assert.equal(compareVersions('1.10.0', '1.9.9'), 1); assert.equal(compareVersions('1.3.1', '1.3.2'), -1); assert.equal(compareVersions('1.3.2', '1.3.2'), 0); });
function mockApi(build = 386, manifests = null) {
  const events = [], data = new Map();
  const api = { events, release: async (tag, _commit, create) => { if (create) events.push('create:' + tag); return { id: tag, tag_name: tag }; }, assets: async rel => {
    const initial = CHANNELS.filter(c => c.tag === rel.tag_name).map(c => ({ name: `${c.id}-update.json`, browser_download_url: c.id }));
    const current = data.get(rel.tag_name) || new Map(); return [...initial.filter(a => !current.has(a.name)), ...current.values()];
  }, fetcher: async url => ({ ok: true, json: async () => manifests?.[url] || ({ build }) }), put: async (rel, item) => { events.push('put:' + item.name); if (!data.has(rel.tag_name)) data.set(rel.tag_name, new Map()); data.get(rel.tag_name).set(item.name, item); }, verify: async (_asset, item) => events.push('verify:' + item.name) };
  return api;
}
test('all data before manifests; web deployment required; final read-back', async t => {
  const f = fixture(t), v = validateStage(f.dir, { gates: false }), api = mockApi();
  const done = await publish(f.dir, api, { validated: v, webPublish: async () => api.events.push('WEB') });
  assert.equal(done.commit, f.r.commit); const web = api.events.indexOf('WEB');
  for (const name of ['payesh-native.apk', 'payesh-owner.apk', 'payesh-native32-setup.exe']) assert.ok(api.events.indexOf('put:' + name) < web);
  for (const c of CHANNELS) assert.ok(api.events.indexOf(`put:${c.id}-update.json`) > web);
  assert.equal(api.events.filter(e => e.startsWith('verify:')).length, v.uploads.length);
});
test('non-increasing live build causes ZERO writes', async t => { const f = fixture(t), api = mockApi(10000); await assert.rejects(publish(f.dir, api, { validated: validateStage(f.dir, { gates: false }), webPublish: async () => {} }), /non-increasing/); assert.deepEqual(api.events, []); });
test('missing web publisher causes ZERO writes', async t => { const f = fixture(t), api = mockApi(); await assert.rejects(publish(f.dir, api, { validated: validateStage(f.dir, { gates: false }) }), /web publisher/); assert.deepEqual(api.events, []); });
test('failed web publish never advances native manifest pointers', async t => { const f = fixture(t), api = mockApi(); await assert.rejects(publish(f.dir, api, { validated: validateStage(f.dir, { gates: false }), webPublish: async () => { throw Error('offline'); } }), /offline/); assert.ok(!api.events.some(e => /put:.*-update.json/.test(e))); });
test('GitHub client refuses Actions endpoint and untrusted credential destination', async () => { const api = new GitHub('synthetic-token', async () => { throw Error('must not call'); }); await assert.rejects(api.request('https://evil.invalid'), /Unexpected/); await assert.rejects(api.request('https://api.github.com/repos/rezaa2544/payesh.local/actions/runs'), /Unexpected/); });
test('public read-back mismatch is fatal', async () => { const api = new GitHub('synthetic-token', async () => ({ ok: true, arrayBuffer: async () => Buffer.from('wrong') })); await assert.rejects(api.verify({ browser_download_url: 'https://github.com/synthetic' }, { name: 'synthetic', hash: sha(Buffer.from('expected')) }), /hash mismatch/); });
test('source check reports version consistency separately from publication admission', () => {
  assert.deepEqual(synchronize(ROOT).changes, []);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/release/agent-release.mjs'), 'check-source'], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
  assert.equal(r.status, 0); assert.match(r.stdout, /version consistency only; not publication authorization/);
  if (activeWorkflows(ROOT).length) assert.match(r.stdout, /AGENT-DIRECT-PUBLISH-BLOCKED/);
});
test('direct agent publisher stays fail-closed whenever any workflow is active', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-agent-wf-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, '.github/workflows'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), 'not active'); assert.deepEqual(activeWorkflows(root), []); assert.doesNotThrow(() => assertAgentOnlyPublisher(root));
  for (const name of ['one.yml', 'two.YAML']) {
    fs.writeFileSync(path.join(dir, name), 'test'); assert.throws(() => assertAgentOnlyPublisher(root), /Active Actions workflow/); fs.unlinkSync(path.join(dir, name));
  }
  if (activeWorkflows(ROOT).length) {
    for (const command of ['verify-stage', 'publish']) {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/release/agent-release.mjs'), command, '/not-a-real-stage'], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
      assert.equal(r.status, 1); assert.match(r.stderr, /Active Actions workflow/);
    }
  }
});

test('agent publisher covers every current public installer/portable/checksum link', t => { const f = fixture(t), v = validateStage(f.dir, { gates: false }); const have = new Set(v.uploads.map(a => `${a.tag}/${a.name}`)); for (const [tag, name] of allLinks()) assert.ok(have.has(`${tag}/${name}`), `Public download not covered: ${tag}/${name}`); });

for (const tool of ['sync-version', 'agent-release', 'init-stage', 'build-client', 'record-test', 'assemble-stage', 'publish-pages']) {
  test(`${tool} refuses execution in Actions before doing any work`, () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/release', tool + '.mjs')], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
    assert.equal(r.status, 1); assert.match(r.stderr, /Actions execution is forbidden/);
  });
}

test('Windows tool launch uses encoded PowerShell and literal argument escaping', () => {
  const spec = commandSpec('C:\\Program Files\\Flutter\\flutter.bat', ["a'b", 'x; exit 99', 'space value'], 'win32');
  assert.equal(spec.program, 'powershell.exe'); assert.ok(!spec.args.includes('/c'));
  const script = Buffer.from(spec.args.at(-1), 'base64').toString('utf16le');
  assert.ok(script.includes("'a''b'")); assert.ok(script.includes("'x; exit 99'"));
});
test('direct process wrapper preserves stdout and exit status', () => {
  const x = agentSpawn(process.execPath, ['-e', 'process.stdout.write("agent-process-ok");process.exit(7)'], { encoding: 'utf8' });
  assert.equal(x.status, 7); assert.equal(x.stdout, 'agent-process-ok');
});

test('an interrupted publication can resume only with identical same-build manifests', async t => {
  const f = fixture(t), v = validateStage(f.dir, { gates: false });
  const manifests = Object.fromEntries(CHANNELS.map(c => [c.id, JSON.parse(fs.readFileSync(path.join(f.dir, c.tag, `${c.id}-update.json`)))]));
  const api = mockApi(10000, manifests);
  const r = await publish(f.dir, api, { validated: v, webPublish: async () => {} });
  assert.equal(r.build, 10000);
  manifests.app = { ...manifests.app, commit: 'b'.repeat(40) };
  const refused = mockApi(10000, manifests);
  await assert.rejects(publish(f.dir, refused, { validated: v, webPublish: async () => {} }), /non-increasing/);
  assert.deepEqual(refused.events, []);
});
