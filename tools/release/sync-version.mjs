#!/usr/bin/env node
// package.json is the single version source; no SDK or GitHub Actions required.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export function synchronize(root = ROOT, write = false) {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('A three-component release version is required');
  const changes = [];
  function patch(file, transform) {
    const p = path.join(root, file), before = fs.readFileSync(p, 'utf8'), after = transform(before);
    if (before !== after) { changes.push(file); if (write) fs.writeFileSync(p, after); }
  }
  for (const [app, constant] of [['app', 'appVersionBase'], ['owner', 'ownerVersionBase']]) {
    patch(`apps/payesh/${app}/pubspec.yaml`, s => {
      if (!/^version: .+$/m.test(s)) throw Error(`Missing ${app} pubspec version`);
      return s.replace(/^version: .+$/m, `version: ${version}+1`);
    });
    patch(`apps/payesh/${app}/lib/src/update/${app}_update.dart`, s => {
      const re = new RegExp(`const String ${constant} = '[^']+';`);
      if (!re.test(s)) throw Error(`Missing ${constant}`);
      return s.replace(re, `const String ${constant} = '${version}';`);
    });
  }
  patch('package-lock.json', s => {
    const j = JSON.parse(s); j.version = version; j.packages[''].version = version;
    return JSON.stringify(j, null, 2) + '\n';
  });
  for (const [file, re, replacement] of [
    ['client/app.js', /const CLIENT_VERSION = '[^']*';/, `const CLIENT_VERSION = '${version}';`],
    /* نوت بازبینی مستقل: ثابت OWNER_VERSION در apps/owner-panel/web/app.js دیگر وجود ندارد —
       «چه چیزهایی تازه است» آن پنل با gen-whats-new-179.mjs از RELEASE_NOTES ساخته می‌شود. */
  ]) patch(file, s => s.replace(re, replacement));
  return { version, changes };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.env.GITHUB_ACTIONS) throw Error('GitHub Actions execution is forbidden');
    const args = process.argv.slice(2);
    if (args.length !== 1 || !['--check', '--write'].includes(args[0])) throw Error('Usage: sync-version.mjs --check|--write');
    const r = synchronize(ROOT, args[0] === '--write');
    console.log(JSON.stringify(r, null, 2));
    if (args[0] === '--check' && r.changes.length) process.exitCode = 1;
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
