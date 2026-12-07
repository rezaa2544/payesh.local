#!/usr/bin/env node
// Allocate a shared build above all currently published editions; fail on unreadable feeds.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, synchronize } from './sync-version.mjs';
import { CHANNELS, REPO } from './agent-release.mjs';
try {
  if (process.env.GITHUB_ACTIONS) throw Error('Actions execution is forbidden');
  const [dir, extra] = process.argv.slice(2); if (!dir || extra) throw Error('Usage: init-stage.mjs ABSOLUTE_STAGE_DIRECTORY');
  const stage = path.resolve(dir);
  if (stage === ROOT || stage.startsWith(ROOT + path.sep)) throw Error('Keep stage outside the source checkout');
  if (fs.existsSync(path.join(stage, 'release.json'))) throw Error('Stage already initialized; refusing to replace its identity');
  if (synchronize(ROOT).changes.length) throw Error('Version drift');
  if (execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim()) throw Error('Commit reviewed source before allocating a release');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const previous = {};
  for (const c of CHANNELS) {
    const res = await fetch(`https://github.com/${REPO}/releases/download/${c.tag}/${c.id}-update.json`, { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) throw Error('Cannot read live ' + c.id);
    const m = await res.json(); if (!Number.isSafeInteger(m.build) || m.build <= 0) throw Error('Invalid live build ' + c.id); previous[c.id] = m.build;
  }
  const build = Math.max(10000, ...Object.values(previous).map(n => n + 1));
  if (build + 100000 > 2100000000) throw Error('Android versionCode exhausted; explicit migration required');
  const r = { schema: 'payesh-agent-release/1', version: synchronize(ROOT).version, commit, build, previous, signers: {}, tests: {} };
  for (const [id, key] of [['app', 'PAYESH_APP_CERT_SHA256'], ['owner', 'PAYESH_OWNER_CERT_SHA256']]) {
    const fingerprint = process.env[key]; if (fingerprint) { if (!/^[a-fA-F0-9]{64}$/.test(fingerprint)) throw Error('Invalid certificate fingerprint ' + id); r.signers[id] = fingerprint.toLowerCase(); }
  }
  fs.mkdirSync(stage, { recursive: true }); fs.writeFileSync(path.join(stage, 'release.json'), JSON.stringify(r, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify({ version: r.version, commit, build }));
} catch (e) { console.error('AGENT-INIT-BLOCKED ' + e.message); process.exitCode = 1; }
