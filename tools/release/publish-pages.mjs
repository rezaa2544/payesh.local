#!/usr/bin/env node
// Run by a release agent with an installed, reviewed wrangler CLI; never by Actions.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { agentSpawn } from './process.mjs';
const dir = path.resolve(process.argv[2] || '');
const fail = m => { throw Error(m); };
try {
  if (process.env.GITHUB_ACTIONS) fail('Actions execution is forbidden');
  if (!process.argv[2] || !process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) fail('Directory and secure Pages credentials required');
  const version = JSON.parse(fs.readFileSync(path.join(dir, 'version.json')));
  const publicURL = 'https://app.payeshschool.ir';
  const live = await fetch(publicURL + '/version.json', { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
  if (!live.ok) fail('Cannot read current public web version; refusing blind deployment');
  const old = await live.json();
  let previousBuild = old.build_number;
  if (previousBuild === undefined) {
    // Migration from the old publisher, which overwrote version.json with only {version}.
    const status = await fetch(publicURL + '/download/web-app-status.json', { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
    if (!status.ok) fail('Cannot establish previous web build during migration');
    previousBuild = (await status.json()).run_number;
  }
  const identicalRetry = Number(previousBuild) === Number(version.build_number) && old.version === version.version && old.commit === version.commit;
  if (!Number.isSafeInteger(Number(previousBuild)) || (Number(previousBuild) >= Number(version.build_number) && !identicalRetry)) fail('Web build must increase monotonically');
  if (!identicalRetry) {
  const result = agentSpawn(process.env.WRANGLER || 'wrangler', ['pages', 'deploy', dir, '--project-name=payesh-app', '--branch=main', `--commit-hash=${version.commit}`, '--commit-dirty=false'], { stdio: 'inherit', shell: false });
  if (result.error || result.status !== 0) fail('Pages deployment failed');
  }
  const res = await fetch(publicURL + '/version.json', { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) fail('Public version read-back failed');
  const got = await res.json();
  if (got.version !== version.version || Number(got.build_number) !== Number(version.build_number) || got.commit !== version.commit) fail('Public web identity mismatch; NOT published successfully');
  for (const name of ['index.html', 'main.dart.js', 'flutter_bootstrap.js']) {
    const response = await fetch(publicURL + '/' + name, { signal: AbortSignal.timeout(60000), headers: { 'Cache-Control': 'no-cache' } });
    if (!response.ok) fail('Web file read-back failed: ' + name);
    const hash = b => crypto.createHash('sha256').update(b).digest('hex');
    if (hash(Buffer.from(await response.arrayBuffer())) !== hash(fs.readFileSync(path.join(dir, name)))) fail('Web content mismatch: ' + name);
  }
  console.log('AGENT-PAGES-PUBLISHED-OK ' + version.version);
} catch (e) { console.error('AGENT-PAGES-BLOCKED ' + e.message); process.exitCode = 1; }
