#!/usr/bin/env node
// Execute a real agent test, then bind its successful log to exact artifact hashes.
// Usage: record-test.mjs STAGE TARGET artifact... -- program arg...
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { agentSpawn } from './process.mjs';
import { ROOT } from './sync-version.mjs';
import { safeFile, sha } from './agent-release.mjs';
try {
  if (process.env.GITHUB_ACTIONS) throw Error('Actions execution is forbidden');
  const args = process.argv.slice(2), sep = args.indexOf('--');
  if (sep < 3 || sep === args.length - 1) throw Error('Usage: record-test.mjs STAGE TARGET artifact... -- program arg...');
  const [stage, target] = args;
  if (!['school-windows64', 'owner-windows64', 'school-windows32', 'owner-windows32', 'school-android', 'owner-android', 'web', 'server'].includes(target)) throw Error('Unknown test target');
  const receiptFile = safeFile(stage, 'release.json'), r = JSON.parse(fs.readFileSync(receiptFile));
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  if (head !== r.commit) throw Error('Stage/source commit mismatch');
  if (execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim()) throw Error('Tests require clean reviewed source');
  const artifacts = Object.fromEntries(args.slice(2, sep).map(rel => [rel, sha(fs.readFileSync(safeFile(stage, rel)))]));
  delete r.tests?.[target];
  fs.writeFileSync(receiptFile, JSON.stringify(r, null, 2) + '\n');
  const [program, ...argv] = args.slice(sep + 1);
  const log = `logs/${target}.txt`; fs.mkdirSync(path.join(stage, 'logs'), { recursive: true });
  const fd = fs.openSync(path.join(stage, log), 'w');
  let result;
  try { result = agentSpawn(program, argv, { cwd: ROOT, shell: false, stdio: ['ignore', fd, fd] }); } finally { fs.closeSync(fd); }
  if (result.error || result.status !== 0) { delete r.tests?.[target]; fs.writeFileSync(receiptFile, JSON.stringify(r, null, 2) + '\n'); throw Error(`Test failed: ${target}; inspect ${log}. No successful receipt recorded.`); }
  for (const [rel, hash] of Object.entries(artifacts)) if (sha(fs.readFileSync(safeFile(stage, rel))) !== hash) throw Error('Test modified the artifact: ' + rel);
  r.tests ||= {}; r.tests[target] = { version: r.version, commit: r.commit, build: r.build, command: JSON.stringify([program, ...argv]), exit_code: 0, log, log_sha256: sha(fs.readFileSync(path.join(stage, log))), artifacts };
  fs.writeFileSync(receiptFile, JSON.stringify(r, null, 2) + '\n'); console.log('AGENT-TEST-RECORDED ' + target);
} catch (e) { console.error(e.message); process.exitCode = 1; }
