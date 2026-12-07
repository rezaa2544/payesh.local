#!/usr/bin/env node
// Direct agent build wrapper. Toolchains must already be installed on the agent machine.
// Usage: build-client.mjs STAGE app|owner android|web|windows
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { agentSpawn } from './process.mjs';
import { ROOT, synchronize } from './sync-version.mjs';
import { safeFile, sha } from './agent-release.mjs';
try {
  if (process.env.GITHUB_ACTIONS) throw Error('Actions execution is forbidden');
  const [stage, app, platform, extra] = process.argv.slice(2);
  if (extra || !stage || !['app', 'owner'].includes(app) || !['android', 'web', 'windows'].includes(platform)) throw Error('Usage: build-client.mjs STAGE app|owner android|web|windows');
  const r = JSON.parse(fs.readFileSync(safeFile(stage, 'release.json')));
  if (synchronize(ROOT).changes.length) throw Error('Version drift');
  if (r.commit !== execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()) throw Error('Source/stage SHA mismatch');
  if (execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim()) throw Error('Build requires clean reviewed source');
  if (r.version !== JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'))).version || !Number.isSafeInteger(r.build) || r.build < 10000 || r.build + 100000 > 2100000000) throw Error('Invalid version/build identity');
  if (platform === 'windows' && process.platform !== 'win32') throw Error('A Windows agent with Visual Studio C++ and Inno Setup is required');
  const flutter = process.env.FLUTTER || 'flutter';
  const command = (program, args, opts = {}) => {
    const x = agentSpawn(program, args, { cwd: path.join(ROOT, 'apps/payesh', app), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
    if (x.error || x.status !== 0) throw Error(`${program} failed: ${(x.stderr || x.error?.message || '').slice(-1000)}`);
    return x.stdout;
  };
  const sdk = JSON.parse(command(flutter, ['--version', '--machine']));
  if (sdk.frameworkRevision !== 'c197ca5199e9ee5661e865596c9c07294dfab51c' || sdk.flutterVersion !== '3.47.9') throw Error('Use the pinned Flutter 3.47.9 toolchain');
  const env = { ...process.env };
  if (platform === 'android') {
    const prefix = app === 'app' ? 'PAYESH_' : 'PAYESH_OWNER_';
    for (const key of ['KEYSTORE', 'KEYSTORE_PASS', 'KEY_ALIAS', 'KEY_PASS']) if (!env[prefix + key]) throw Error('Missing secure signing environment: ' + prefix + key);
    env[app === 'app' ? 'PAYESH_NATIVE_REQUIRE_RELEASE_SIGNING' : 'PAYESH_OWNER_REQUIRE_RELEASE_SIGNING'] = 'true';
  }
  const args = ['build', platform === 'android' ? 'apk' : platform, '--release', `--build-name=${r.version}`, `--build-number=${app === 'owner' && platform === 'android' ? r.build + 100000 : r.build}`, `--dart-define=PAYESH_${app === 'app' ? 'APP' : 'OWNER'}_BUILD=${r.build}`];
  /* ردیف ۲۳۹-الف (تصمیم مالک: «رفع موانع و کندی»): آدرس سطل آروان دیگر در ساخت پخته نمی‌شود؛
     پروب زنده نشان داد آن مسیر پس از ~۱۰ ثانیه خطا می‌دهد و بازیابی اتصال را کند می‌کند. کشف
     خودکار روی دامنهٔ ثابت payeshschool.ir می‌ماند (SchoolDirectoryClient: دامنه → آینهٔ گیت‌هاب
     → سرور مرکزی) و سقف هر منبع همان تایم‌اوت ۱۰ثانیه‌ای است. */
  if (platform === 'web') args.push('--no-web-resources-cdn', '--no-wasm-dry-run', '--no-source-maps', '-O2');
  command(flutter, ['pub', 'get', '--enforce-lockfile']);
  const logs = path.join(stage, 'logs'); fs.mkdirSync(logs, { recursive: true });
  const fd = fs.openSync(path.join(logs, `build-${app}-${platform}.txt`), 'w');
  try { command(flutter, args, { env, stdio: ['ignore', fd, fd] }); } finally { fs.closeSync(fd); }
  const appRoot = path.join(ROOT, 'apps/payesh', app);
  if (platform === 'android') {
    const tag = app === 'app' ? 'native-continuous' : 'owner-continuous', name = app === 'app' ? 'payesh-native.apk' : 'payesh-owner.apk';
    fs.mkdirSync(path.join(stage, tag), { recursive: true }); fs.copyFileSync(path.join(appRoot, 'build/app/outputs/flutter-apk/app-release.apk'), path.join(stage, tag, name));
  } else if (platform === 'web') {
    const out = path.join(appRoot, 'build/web');
    if (app === 'app') {
      const url = 'https://github.com/simolus3/sqlite3.dart/releases/download/sqlite3-3.9.1/sqlite3mc.wasm';
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (!response.ok) throw Error('SQLite wasm download failed');
      const data = Buffer.from(await response.arrayBuffer());
      if (sha(data) !== '408a1d9bf8071bfb6e91aba005e6c8e2072c240784e1d199bbd7eb441dd5ea94') throw Error('SQLite wasm digest mismatch');
      fs.writeFileSync(path.join(out, 'sqlite3mc.wasm'), data);
    }
    fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version: r.version, build_number: r.build, commit: r.commit }) + '\n');
    if (app === 'app') {
      fs.mkdirSync(path.join(out, 'download'), { recursive: true });
      fs.writeFileSync(path.join(out, 'download/web-app-status.json'), JSON.stringify({ version: r.version, build: r.build, run_number: r.build, commit: r.commit, publisher: 'agent' }) + '\n');
    }
    const destination = path.join(stage, app === 'app' ? 'web' : 'owner-web');
    fs.rmSync(destination, { recursive: true, force: true });
    fs.cpSync(out, destination, { recursive: true });
  }
  console.log(`AGENT-BUILD-OK ${app}/${platform}; installers and installed-app tests remain mandatory`);
} catch (e) { console.error('AGENT-BUILD-BLOCKED ' + e.message); process.exitCode = 1; }
