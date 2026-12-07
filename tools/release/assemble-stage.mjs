#!/usr/bin/env node
// Finish metadata/checksums after every agent has supplied its actual built files.
// This does NOT generate test receipts, installers or successful evidence.
import fs from 'node:fs';
import path from 'node:path';
import { CHANNELS, sha, safeFile } from './agent-release.mjs';
try {
  if (process.env.GITHUB_ACTIONS) throw Error('Actions execution is forbidden');
  const [stage, extra] = process.argv.slice(2); if (!stage || extra) throw Error('Usage: assemble-stage.mjs STAGE');
  const r = JSON.parse(fs.readFileSync(safeFile(stage, 'release.json')));
  for (const c of CHANNELS) {
    const manifest = path.join(stage, c.tag, `${c.id}-update.json`);
    const m = JSON.parse(fs.readFileSync(manifest));
    if (m.commit !== r.commit || m.build !== r.build || m.version !== r.version) throw Error('Cannot relabel a different build: ' + c.id);
    if (c.apk) {
      const b = fs.readFileSync(safeFile(stage, `${c.tag}/${c.apk}`));
      if (m.android?.sha256 !== sha(b) || m.android?.size !== b.length) throw Error('APK hash missing or incorrect: ' + c.id);
    }
    if (c.status) fs.writeFileSync(path.join(stage, c.tag, c.status), JSON.stringify({
      kind: c.id.endsWith('32') ? 'web32-compat' : 'native-flutter', version: r.version, commit: r.commit,
      run_number: r.build, publisher: 'agent', webview: c.id.endsWith('32'),
      evidence: 'See release.json and hash-bound test receipts; this status alone is not proof of testing.',
    }, null, 2) + '\n');
  }
  const p = safeFile(stage, 'continuous/manifest.json'), m = JSON.parse(fs.readFileSync(p));
  if (m.version !== r.version) throw Error('Server release version mismatch');
  // The server source must already have been built for this version; retain its original file hashes.
  m.commit = r.commit; m.build = r.build; fs.writeFileSync(p, JSON.stringify(m, null, 2) + '\n');
  for (const tag of ['native-continuous', 'owner-continuous', 'win32-continuous', 'school-server-continuous', 'continuous']) {
    const folder = path.join(stage, tag), names = fs.readdirSync(folder).filter(n => n !== 'SHA256SUMS').sort();
    const lines = names.map(n => { if (/[\\/\r\n]/.test(n)) throw Error('Invalid asset name'); const b = fs.readFileSync(safeFile(folder, n)); return sha(b) + '  ' + n; });
    fs.writeFileSync(path.join(folder, 'SHA256SUMS'), lines.join('\n') + '\n');
  }
  console.log('AGENT-METADATA-ASSEMBLED; full stage validation and tests are still required');
} catch (e) { console.error(e.message); process.exitCode = 1; }
