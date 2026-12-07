'use strict';
// Upgrade regression: clean only known, obsolete UI files; preserve shared libs/data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const iss = fs.readFileSync(path.join(root, 'install/windows/data-service/payesh-data-service.iss'), 'utf8');
const block = iss.match(/^\[InstallDelete\][ \t]*\r?\n([\s\S]*?)(?=^\[|(?![\s\S]))/m);
assert(block, 'installer must clean legacy UI on upgrades');
const files = [...block[1].matchAll(/^Type:\s*files;\s*Name:\s*"\{app\}\\client\\([^"*?]+)"/gm)].map(m => m[1].replace(/\\/g, '/'));
assert(files.length > 0, 'explicit UI files only');
assert(!/\*|\?|filesandordirs|\{app\}\\client\\lib|\{commonappdata\}/i.test(block[1]), 'must not delete arbitrary files, shared libraries, or data');
const ui = [];
for (const entry of fs.readdirSync(path.join(root, 'client'), {withFileTypes:true})) {
  if (entry.isFile()) ui.push(entry.name);
  else if (entry.isDirectory() && entry.name === 'icons') for (const name of fs.readdirSync(path.join(root, 'client', entry.name))) ui.push('icons/' + name);
}
for (const name of ui) assert(files.includes(name), 'legacy UI file not cleaned: ' + name);
const workflow = fs.readFileSync(path.join(root, '.github/agent-workflow-reference/native-client.yml'), 'utf8');
assert(workflow.includes('UPGRADE-LEGACY-UI-CLEANUP-OK'), 'native CI must exercise upgrade cleanup');
console.log('DATA-SERVICE-UPGRADE-SAFETY-OK known UI files=' + ui.length);
