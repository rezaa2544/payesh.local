#!/usr/bin/env node
'use strict';
/* انتظار برای اتمام همهٔ اجراهای main روی SHA داده‌شده + گزارش نهایی */
const { execFileSync } = require('node:child_process');
const sha = process.argv[2];
if (!sha) { console.error('usage: node wait-main-ci.cjs <sha>'); process.exit(2); }
const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' });
function runs() {
  const out = gh(['run', 'list', '--branch', 'main', '--commit', sha, '--limit', '40', '--json', 'databaseId,workflowName,status,conclusion']);
  return JSON.parse(out.replace(/^\uFEFF/, ''));
}
const seen = new Map();
for (let i = 0; i < 60; i++) {
  const rs = runs();
  if (rs.length) {
    for (const r of rs) seen.set(r.databaseId, r);
    const pending = rs.filter(r => r.status !== 'completed');
    console.log(`[${i}] pending=${pending.length} — ${rs.filter(r => r.status !== 'completed').map(r => r.workflowName).join(', ') || 'هیچ'}`);
    if (pending.length === 0) break;
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
}
const all = [...seen.values()];
for (const r of all) console.log(`${r.conclusion || r.status}\t${r.workflowName}\t#${r.databaseId}`);
const bad = all.filter(r => r.conclusion && !['success', 'skipped', 'neutral'].includes(r.conclusion));
console.log(bad.length ? 'CI-FAIL count=' + bad.length : 'CI-ALL-GREEN runs=' + all.length);
process.exit(bad.length ? 1 : 0);
