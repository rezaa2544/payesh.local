'use strict';
// Release manifest must be reproducible and reject *both* changed and removed files.
// A tiny throw-away repository ensures no project release files are modified.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-release-stable-'));
try {
  for (const d of ['scripts', 'client', 'server', 'docs', 'install']) {
    fs.mkdirSync(path.join(root, d), { recursive: true });
  }
  fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'build-release.mjs'), path.join(root, 'scripts', 'build-release.mjs'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"version":"1.2.3"}\n');
  fs.writeFileSync(path.join(root, 'client', 'app.js'), "const CLIENT_VERSION = 'old';\n");
  const server = path.join(root, 'server', 'example.js');
  fs.writeFileSync(server, 'original\n');
  const build = () => spawnSync(process.execPath, [path.join(root, 'scripts', 'build-release.mjs')], {
    cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env, FORCE: '' },
  });
  let result = build();
  assert.equal(result.status, 0, result.stderr);
  const manifestPath = path.join(root, 'releases', 'manifest.json');
  const historyPath = path.join(root, 'releases', 'history', '1.2.3.json');
  const original = fs.readFileSync(manifestPath, 'utf8');
  assert.equal(original, fs.readFileSync(historyPath, 'utf8'));
  assert.equal(JSON.parse(original).version, '1.2.3');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
  result = build();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), original, 'unchanged build must be byte-stable');
  assert.equal(fs.readFileSync(historyPath, 'utf8'), original);
  fs.writeFileSync(server, 'modified\n');
  result = build();
  assert.notEqual(result.status, 0, 'changed content for same version must fail');
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), original, 'failure must not overwrite manifest');
  assert.equal(fs.readFileSync(historyPath, 'utf8'), original);
  fs.rmSync(server);
  result = build();
  assert.notEqual(result.status, 0, 'removed file for same version must fail');
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), original);
  assert.equal(fs.readFileSync(historyPath, 'utf8'), original);
  fs.writeFileSync(server, 'original\n');
  fs.writeFileSync(path.join(root, 'RELEASE_NOTES.json'), JSON.stringify({ '1.2.3': ['changed note'] }));
  result = build();
  assert.notEqual(result.status, 0, 'changed notes for same version must fail');
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), original);
  assert.equal(fs.readFileSync(historyPath, 'utf8'), original);
  console.log('RELEASE-STABILITY-OK checks=5');
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
