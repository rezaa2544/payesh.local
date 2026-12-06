#!/usr/bin/env node
// Agent-only release validation/publication. Uses the Releases API, NEVER the Actions API.
// Existing client URLs and schemas stay unchanged. Validate ALL channels before any write.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { agentSpawn } from './process.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readZip } from '../native-independence-gate.mjs';
import { parseApksigner } from '../android-release-check-76.mjs';
import { ROOT, synchronize } from './sync-version.mjs';
export const REPO = 'rezaa2544/payesh.local';
export const CHANNELS = [
  { id: 'app', tag: 'native-continuous', zip: 'payesh-native-windows.zip', exe: 'payesh_app.exe', apk: 'payesh-native.apk', setup: 'payesh-native-setup.exe', status: 'school-native-status.json' },
  { id: 'owner', tag: 'owner-continuous', zip: 'payesh-owner-windows.zip', exe: 'payesh_owner.exe', apk: 'payesh-owner.apk', setup: 'payesh-owner-setup.exe', status: 'owner-native-status.json' },
  { id: 'app32', tag: 'win32-continuous', zip: 'payesh-native32-windows.zip', exe: 'payesh_app.exe', setup: 'payesh-native32-setup.exe' },
  { id: 'owner32', tag: 'win32-continuous', zip: 'payesh-owner32-windows.zip', exe: 'payesh_owner.exe', setup: 'payesh-owner32-setup.exe', status: 'win32-status.json' },
];
export const REQUIRED_LOG_MARKERS = {
  'school-windows64': ['INSTALLER-77-OK install+gate+uninstall', 'UPDATE-RELAUNCH-OK name=app '],
  'owner-windows64': ['OWNER-INSTALLER-OK upgrade-from-webview=True ', 'OWNER-UPDATE-E2E-OK delta-apply=ok rollback=ok', 'UPDATE-RELAUNCH-OK name=owner '],
  'school-windows32': ['INSTALLER-WEB32-OK app install+gate+e2e+uninstall'],
  'owner-windows32': ['INSTALLER-WEB32-OK owner install+gate+e2e+uninstall'],
  'school-android': ['ANDROID-EMULATOR-SMOKE-OK api=21', 'ANDROID-EMULATOR-SMOKE-OK api=23'],
  'owner-android': ['OWNER-ANDROID-UPGRADE-OK same-signer', 'ANDROID-EMULATOR-SMOKE-OK api=21', 'ANDROID-EMULATOR-SMOKE-OK api=23'],
  server: ['DATA-SERVICE-127-OK install+headless+lan-it+uninstall', 'NATIVE-LAN-INSTALLED-IT-OK'],
};
export const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const assert = (ok, why) => { if (!ok) throw Error(why); };
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
// Source consistency is not publication authorization. Active CI workflows are now
// supported; the legacy direct publisher must still refuse a second writer.
export function activeWorkflows(root = ROOT) {
  const dir = path.join(root, '.github/workflows');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /\.ya?ml$/i.test(f)).sort();
}
export function assertAgentOnlyPublisher(root = ROOT) {
  assert(activeWorkflows(root).length === 0, 'Active Actions workflow found; direct agent publication is disabled to prevent concurrent publishers');
}
export function safeFile(root, rel) {
  assert(typeof rel === 'string' && rel.length > 0 && !path.isAbsolute(rel), 'Invalid relative file');
  const base = fs.realpathSync(root), p = path.resolve(base, rel);
  assert(p.startsWith(base + path.sep), 'File escapes stage: ' + rel);
  const real = fs.realpathSync(p);
  assert(real.startsWith(base + path.sep) && fs.statSync(real).isFile(), 'Unsafe stage file: ' + rel);
  return real;
}
export function validateManifest(m, { id, version, commit, build, blobs, files }) {
  const schema = id.startsWith('app') ? 'payesh-app-update/1' : 'payesh-owner-update/1';
  assert(m.schema === schema && m.build === build && m.commit === commit, `${id}: manifest identity mismatch`);
  assert(m.version === version, `${id}: release version missing/mismatched`);
  assert(Array.isArray(m.files) && m.files.length > 0 && m.files.length <= 4000, `${id}: empty/oversized file list`);
  const seen = new Set();
  for (const f of m.files) {
    assert(typeof f.path === 'string' && /^[A-Za-z0-9._+\-/]+$/.test(f.path) && !f.path.split('/').some(s => !s || s === '.' || s === '..'), `${id}: unsafe path`);
    assert(!seen.has(f.path.toLowerCase()), `${id}: duplicate path`); seen.add(f.path.toLowerCase());
    assert(/^[a-f0-9]{64}$/.test(f.sha256) && Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= 256 * 1024 * 1024, `${id}: bad file metadata`);
    const gz = fs.readFileSync(safeFile(blobs, f.sha256 + '.gz'));
    assert(gz.length === f.gz_size, `${id}: compressed size mismatch`);
    const raw = zlib.gunzipSync(gz, { maxOutputLength: 256 * 1024 * 1024 });
    assert(raw.length === f.size && sha(raw) === f.sha256, `${id}: blob hash mismatch`);
    if (files) {
      assert(files.has(f.path), `${id}: missing zip entry ${f.path}`);
      const b = files.get(f.path)();
      assert(b.length === f.size && sha(b) === f.sha256, `${id}: zip/manifest mismatch ${f.path}`);
    }
  }
  if (files) for (const name of files.keys()) {
    if (!/^unins\d+\.(exe|dat|msg)$/i.test(name)) assert(seen.has(name.toLowerCase()), `${id}: unlisted zip entry ${name}`);
  }
}
function run(tool, args, opts = {}) {
  const r = agentSpawn(tool, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts });
  assert(!r.error && r.status === 0, `${path.basename(tool)} failed: ${(r.stderr || r.stdout || r.error?.message || '').slice(-2500)}`);
  return r.stdout;
}
export function validateStage(stage, { gates = true } = {}) {
  stage = fs.realpathSync(stage);
  const r = json(safeFile(stage, 'release.json'));
  assert(r.schema === 'payesh-agent-release/1', 'Invalid release receipt schema');
  assert(/^\d+\.\d+\.\d+$/.test(r.version) && /^[a-f0-9]{40}$/.test(r.commit), 'Invalid release identity');
  assert(Number.isSafeInteger(r.build) && r.build >= 10000 && r.build + 100000 <= 2100000000, 'Use a shared build >=10000 and an Android-safe versionCode');
  const uploads = [];
  function add(tag, rel) { const p = safeFile(stage, rel); uploads.push({ tag, file: p, name: path.basename(p), hash: sha(fs.readFileSync(p)) }); return p; }
  // Every platform must have an agent test receipt bound to this exact version/commit/build.
  for (const target of ['school-windows64', 'owner-windows64', 'school-windows32', 'owner-windows32', 'school-android', 'owner-android', 'web', 'server']) {
    const e = r.tests?.[target];
    assert(e && e.commit === r.commit && e.build === r.build && e.version === r.version && e.exit_code === 0 && typeof e.command === 'string' && e.command.trim(), `Missing successful agent receipt: ${target}`);
    assert(/^[a-f0-9]{64}$/.test(e.log_sha256 || ''), `Missing log hash: ${target}`);
    assert(sha(fs.readFileSync(safeFile(stage, e.log))) === e.log_sha256, `Test log hash mismatch: ${target}`);
    const log = fs.readFileSync(safeFile(stage, e.log), 'utf8');
    for (const marker of REQUIRED_LOG_MARKERS[target] || []) assert(log.split('\n').some(line => line.startsWith(marker)), `Missing real test marker ${target}: ${marker}`);
    assert(e.artifacts && Object.keys(e.artifacts).length, `Missing tested artifact hashes: ${target}`);
    for (const [rel, hash] of Object.entries(e.artifacts)) assert(sha(fs.readFileSync(safeFile(stage, rel))) === hash, `Tested artifact changed: ${rel}`);
  }
  for (const c of CHANNELS) {
    const base = path.join(stage, c.tag), m = json(safeFile(base, `${c.id}-update.json`));
    const zip = add(c.tag, `${c.tag}/${c.zip}`), setup = add(c.tag, `${c.tag}/${c.setup}`);
    const archive = readZip(fs.readFileSync(zip));
    const names = archive.entries.filter(e => !e.name.endsWith('/'));
    assert(new Set(names.map(e => e.name.toLowerCase())).size === names.length, 'Duplicate zip entries');
    const zipped = new Map(names.map(e => [e.name, () => archive.data(e)]));
    validateManifest(m, { ...r, id: c.id, blobs: path.join(stage, `${c.id}-files`), files: zipped });
    assert(m.files.some(f => f.path === c.exe), `${c.id}: missing executable`);
    const target = c.id === 'app' ? 'school-windows64' : c.id === 'owner' ? 'owner-windows64' : c.id === 'app32' ? 'school-windows32' : 'owner-windows32';
    for (const p of [zip, setup]) assert(r.tests[target].artifacts[path.relative(stage, p).split(path.sep).join('/')] === sha(fs.readFileSync(p)), `Receipt does not cover ${p}`);
    if (c.apk) {
      const apk = add(c.tag, `${c.tag}/${c.apk}`), bytes = fs.readFileSync(apk);
      assert(m.android?.sha256 === sha(bytes) && m.android?.size === bytes.length, `${c.id}: APK does not match manifest`);
      const at = c.id === 'app' ? 'school-android' : 'owner-android';
      assert(r.tests[at].artifacts[`${c.tag}/${c.apk}`] === sha(bytes), `${c.id}: APK not covered by tests`);
      if (gates) {
        assert(/^[a-fA-F0-9]{64}$/.test(r.signers?.[c.id] || ''), `${c.id}: pinned release signing certificate required`);
        const badging = run(process.env.AAPT2 || 'aapt2', ['dump', 'badging', apk]);
        const certs = run(process.env.APKSIGNER || 'apksigner', ['verify', '--verbose', '--print-certs', apk]);
        // Import below is async in CLI; synchronous checker subprocess re-reads SDK output.
        const tmp = path.join(stage, '.agent-verification'); fs.mkdirSync(tmp, { recursive: true });
        fs.writeFileSync(path.join(tmp, c.id + '-badging.txt'), badging); fs.writeFileSync(path.join(tmp, c.id + '-certs.txt'), certs);
        run(process.execPath, ['tools/android-release-check-76.mjs', '--badging', path.join(tmp, c.id + '-badging.txt'), '--certs', path.join(tmp, c.id + '-certs.txt'), '--mode', 'release', '--expect-cert-sha256', r.signers[c.id], '--policy', c.id === 'app' ? 'docs/cloud/76-android-release.json' : 'docs/release/owner-android-policy.json']);
        assert(badging.includes(`versionName='${r.version}'`) && badging.includes(`versionCode='${c.id === 'owner' ? r.build + 100000 : r.build}'`), `${c.id}: APK version mismatch`);
        run(process.execPath, ['tools/native-independence-gate.mjs', '--android', apk, '--windows', zip]);
      }
    } else if (gates) run(process.execPath, ['tools/web32/web32-gate.mjs', '--app', c.id === 'app32' ? 'app' : 'owner', zip, '--version', r.version]);
    for (const h of new Set(m.files.map(f => f.sha256))) add(`${c.id}-files`, `${c.id}-files/${h}.gz`);
    add(c.tag, `${c.tag}/${c.id}-update.json`);
    if (c.status) {
      const p = add(c.tag, `${c.tag}/${c.status}`), s = json(p);
      assert(s.commit === r.commit && s.run_number === r.build && s.version === r.version, `${c.id}: status mismatch`);
    }
  }
  const server = add('school-server-continuous', 'school-server-continuous/payesh-data-service-setup.exe');
  const cloud = add('continuous', 'continuous/payesh-cloud.zip');
  add('continuous', 'continuous/manifest.json');
  const sm = json(path.join(stage, 'continuous/manifest.json'));
  assert(sm.version === r.version && sm.commit === r.commit && sm.build === r.build, 'Server manifest identity mismatch');
  for (const p of [server, cloud]) assert(r.tests.server.artifacts[path.relative(stage, p).split(path.sep).join('/')] === sha(fs.readFileSync(p)), 'Server artifacts not tested');
  const web = json(safeFile(stage, 'web/version.json'));
  assert(web.version === r.version && Number(web.build_number) === r.build && web.commit === r.commit, 'Web identity mismatch');
  if (gates) run(process.execPath, ['tools/web-app/publish.mjs', path.join(stage, 'web')], { env: { ...process.env, PAYESH_WEB_DRY: '1' } });
  // Bind all web files, not just version.json, to the tested artifact tree.
  const walkWeb = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    assert(!e.isSymbolicLink(), 'Web symlinks are forbidden');
    if (e.isDirectory()) walkWeb(p); else { const rel = path.relative(stage, p).split(path.sep).join('/');
      assert(r.tests.web.artifacts[rel] === sha(fs.readFileSync(safeFile(stage, rel))), `Web file not tested: ${rel}`); }
  } }; walkWeb(path.join(stage, 'web'));
  for (const tag of new Set(uploads.filter(a => !a.tag.endsWith('-files')).map(a => a.tag))) {
    const sums = add(tag, `${tag}/SHA256SUMS`), text = fs.readFileSync(sums, 'utf8');
    const rows = text.trim().split('\n').map(l => /^([a-f0-9]{64})  ([^/\\]+)$/.exec(l));
    assert(rows.every(Boolean), `${tag}: invalid SHA256SUMS`);
    const indexed = new Map(rows.map(m => [m[2], m[1]]));
    assert(indexed.size === rows.length, `${tag}: duplicate checksum entries`);
    const expected = uploads.filter(a => a.tag === tag && a.name !== 'SHA256SUMS');
    assert(indexed.size === expected.length, `${tag}: checksum set mismatch`);
    for (const a of expected) assert(indexed.get(a.name) === a.hash, `${tag}: checksum mismatch ${a.name}`);
  }
  return { receipt: r, uploads };
}
export class GitHub {
  constructor(token, fetcher = fetch) { this.token = token; this.fetcher = fetcher; }
  async request(url, options = {}, binary = false) {
    assert(url.startsWith('https://api.github.com/repos/' + REPO + '/releases') || url.startsWith('https://uploads.github.com/repos/' + REPO + '/releases/'), 'Unexpected GitHub API destination');
    const res = await this.fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(180000), headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...options.headers } });
    if (options.allow404 && res.status === 404) return null;
    assert(res.ok, `GitHub API ${res.status} (response body omitted to protect credentials)`);
    if (res.status === 204) return null;
    return binary ? Buffer.from(await res.arrayBuffer()) : res.json();
  }
  async release(tag, commit, create = false) {
    const base = `https://api.github.com/repos/${REPO}/releases`;
    let r = await this.request(base + '/tags/' + encodeURIComponent(tag), { allow404: true });
    if (!r && create) r = await this.request(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag_name: tag, target_commitish: commit, name: tag, prerelease: true, make_latest: 'false', body: 'انتشار توسط ایجنت؛ بدون GitHub Actions.' }) });
    return r;
  }
  async assets(release) {
    const out = [];
    for (let page = 1; ; page++) { const a = await this.request(`https://api.github.com/repos/${REPO}/releases/${release.id}/assets?per_page=100&page=${page}`); out.push(...a); if (a.length < 100) return out; }
  }
  async put(release, item) {
    const old = (await this.assets(release)).find(a => a.name === item.name);
    if (old && item.tag.endsWith('-files')) { await this.verify(old, item); return; }
    if (old) await this.request(`https://api.github.com/repos/${REPO}/releases/assets/${old.id}`, { method: 'DELETE' });
    const a = await this.request(`https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(item.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fs.readFileSync(item.file) });
    await this.verify(a, item);
  }
  async verify(asset, item) {
    // Public CDN read-back: do NOT forward authorization to redirects/CDNs.
    const res = await this.fetcher(asset.browser_download_url, { signal: AbortSignal.timeout(180000), headers: { 'Cache-Control': 'no-cache' } });
    assert(res.ok, `Read-back failed: ${item.name}`);
    assert(sha(Buffer.from(await res.arrayBuffer())) === item.hash, `Read-back hash mismatch: ${item.name}`);
  }
}
export async function publish(stage, api, { validated, webPublish, expectedCommit } = {}) {
  const v = validated || validateStage(stage), r = v.receipt;
  if (api instanceof GitHub) {
    const admission=spawnSync(process.execPath,[path.join(ROOT,'tools/devops/wait-release.mjs'),r.commit],{cwd:ROOT,env:{...process.env,GITHUB_REPOSITORY:REPO,GH_TOKEN:api.token},stdio:'inherit'});
    assert(admission.status===0,'Central DevOps release admission refused');
  }
  if (expectedCommit) assert(expectedCommit === r.commit, 'Release is not the expected source commit');
  // Read every live channel BEFORE any mutation; network/auth failures never mean build zero.
  const releases = new Map();
  for (const c of CHANNELS) {
    let rel = releases.get(c.tag);
    if (!rel) { rel = await api.release(c.tag, r.commit, false); assert(rel, `Missing live channel ${c.tag}; initialize separately`); releases.set(c.tag, rel); }
    const asset = (await api.assets(rel)).find(a => a.name === `${c.id}-update.json`);
    assert(asset, `Missing live manifest ${c.id}`);
    const res = await api.fetcher(asset.browser_download_url, { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
    assert(res.ok, `Cannot read live ${c.id}`); const old = await res.json();
    const candidate = json(path.join(stage, c.tag, `${c.id}-update.json`));
    const identicalRetry = old.build === r.build && JSON.stringify(old) === JSON.stringify(candidate);
    assert(Number.isSafeInteger(old.build) && (r.build > old.build || identicalRetry), `Refusing non-increasing build for ${c.id}: ${r.build} <= ${old.build}`);
    if (old.version) assert(compareVersions(r.version, old.version) >= 0, `Refusing version downgrade ${c.id}`);
  }
  assert(typeof webPublish === 'function', 'A configured web publisher is required; no partial native-only publication');
  // No mutation before all local gates + live preflight passed. Shared single-writer agent required.
  for (const tag of new Set(v.uploads.map(a => a.tag))) if (!releases.has(tag)) releases.set(tag, await api.release(tag, r.commit, true));
  const pointers = a => /(?:-update|status|manifest)\.json$/.test(a.name) || a.name === 'SHA256SUMS';
  for (const item of v.uploads.filter(a => !pointers(a))) await api.put(releases.get(item.tag), item);
  // Atomic Pages deployment before publishing native pointers; across tags this is NOT atomic.
  await webPublish();
  for (const item of v.uploads.filter(pointers)) await api.put(releases.get(item.tag), item);
  for (const item of v.uploads) {
    const a = (await api.assets(releases.get(item.tag))).find(a => a.name === item.name);
    assert(a, `Missing published ${item.tag}/${item.name}`); await api.verify(a, item);
  }
  return { schema: 'payesh-agent-published/1', commit: r.commit, build: r.build, version: r.version, files: v.uploads.length, verified_at: new Date().toISOString() };
}
export function compareVersions(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); assert(x.length === 3 && y.length === 3 && [...x, ...y].every(Number.isSafeInteger), 'Invalid semver'); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]); return 0; }
async function main() {
  assert(!process.env.GITHUB_ACTIONS, 'GitHub Actions execution is forbidden');
  const [command, arg, extra] = process.argv.slice(2); assert(!extra, 'Unexpected arguments');
  if (command === 'check-source') {
    assert(synchronize(ROOT).changes.length === 0, 'Version drift; run sync-version.mjs --write');
    const active = activeWorkflows();
    console.log('AGENT-SOURCE-OK (version consistency only; not publication authorization)');
    if (active.length) console.log(`AGENT-DIRECT-PUBLISH-BLOCKED active_workflows=${active.length}; use the separately gated CI path`);
    return;
  }
  assert(arg && ['verify-stage', 'publish'].includes(command), 'Usage: agent-release.mjs check-source | verify-stage STAGE | publish STAGE');
  assertAgentOnlyPublisher();
  const v = validateStage(arg); console.log(`AGENT-STAGE-OK version=${v.receipt.version} build=${v.receipt.build} files=${v.uploads.length}`);
  if (command === 'verify-stage') return;
  assert(process.env.GH_TOKEN, 'GH_TOKEN required via secure environment, never in source');
  assert(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID, 'Pages credentials missing');
  assert(synchronize(ROOT).changes.length === 0, 'Version drift');
  assert(v.receipt.version === json(path.join(ROOT, 'package.json')).version, 'Stage/source version mismatch');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const changes = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: ROOT, encoding: 'utf8' });
  assert(!changes.trim(), 'Commit reviewed source changes before publication; keep stage outside source');
  for (const c of CHANNELS.filter(c => c.apk)) {
    const res = await fetch(`https://github.com/${REPO}/releases/download/${c.tag}/${c.apk}`, { signal: AbortSignal.timeout(180000), headers: { 'Cache-Control': 'no-cache' } });
    assert(res.ok, `${c.id}: cannot verify previous APK signer`);
    const previous = path.join(arg, '.agent-verification', `previous-${c.id}.apk`);
    fs.writeFileSync(previous, Buffer.from(await res.arrayBuffer()));
    const signer = parseApksigner(run(process.env.APKSIGNER || 'apksigner', ['verify', '--verbose', '--print-certs', previous]));
    assert(signer.verifies && signer.signers.length === 1 && signer.signers[0].sha256 === v.receipt.signers[c.id].toLowerCase(), `${c.id}: signing key changed; installed Android apps cannot upgrade`);
  }
  const result = await publish(arg, new GitHub(process.env.GH_TOKEN), { validated: v, expectedCommit: commit, webPublish: async () => run(process.execPath, ['tools/release/publish-pages.mjs', path.join(arg, 'web')]) });
  fs.writeFileSync(path.join(arg, 'published.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(e => { console.error('AGENT-RELEASE-BLOCKED ' + e.message); process.exitCode = 1; });
