import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function evaluate(policy, evidence, { sha, now = Date.now() } = {}) {
  const errors = [];
  if (policy?.schema !== 1 || !Array.isArray(policy.groups) || !policy.groups.length || new Set(policy.groups).size !== policy.groups.length || !Number.isFinite(policy.maxEvidenceAgeHours) || policy.maxEvidenceAgeHours <= 0 || policy.maxEvidenceAgeHours > 24) errors.push('invalid_policy');
  if (!/^[a-f0-9]{40}$/.test(sha || '')) errors.push('invalid_expected_sha');
  if (!Array.isArray(evidence)) return { ok: false, errors: [...errors, 'missing_evidence'] };
  const byGroup = new Map();
  for (const r of evidence) {
    if (!r || typeof r.group !== 'string') { errors.push('invalid_receipt'); continue; }
    if (byGroup.has(r.group)) errors.push(`duplicate:${r.group}`);
    byGroup.set(r.group, r);
  }
  for (const group of policy?.groups || []) {
    const r = byGroup.get(group);
    if (!r) { errors.push(`missing:${group}`); continue; }
    if (r.schema !== 1 || r.sha !== sha || r.scope !== 'synthetic' || r.treeClean !== true) errors.push(`identity:${group}`);
    if (r.status !== 'success' || r.exitCode !== 0 || !Array.isArray(r.commands) || !r.commands.length || r.commands.some(c => !c || !Array.isArray(c.argv) || !c.argv.length || c.exitCode !== 0)) errors.push(`not_success:${group}`);
    const age = now - Date.parse(r.finishedAt);
    if (!Number.isFinite(age) || age < -300000 || age > policy.maxEvidenceAgeHours * 3600000) errors.push(`stale:${group}`);
  }
  return { ok: errors.length === 0, sha, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [dir, sha] = process.argv.slice(2);
    if (!dir || !sha) throw new Error('usage: node tools/devops/gate.mjs RECEIPT_DIR EXPECTED_SHA');
    const policy = JSON.parse(fs.readFileSync(new URL('../../config/devops/policy.json', import.meta.url)));
    const files = fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.receipt.json'));
    const evidence = files.map(f => JSON.parse(fs.readFileSync(path.join(dir, f))));
    const result = evaluate(policy, evidence, { sha });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } catch { console.error('DEVOPS-GATE-BLOCKED invalid or unreadable evidence'); process.exitCode = 1; }
}
