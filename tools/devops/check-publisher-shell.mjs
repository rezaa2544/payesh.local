import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
// Deliberately limited to the current Ubuntu/Bash publisher workflow subset.
// Refuse unsupported YAML forms instead of silently omitting them.
const names=['owner-native-publish','school-native-publish','win32-publish','web-app-publish','data-service-publish','downloads-page'];
export function scripts(text) {
  assert(!/^\s*shell:/m.test(text),'publisher shell overrides need explicit audit support');
  for(const m of text.matchAll(/^\s*runs-on:\s*(.+)$/gm))assert(/^ubuntu-[\w.]+$/.test(m[1]),'only Ubuntu/Bash publishers supported');
  const lines=text.split('\n'),out=[];
  for(let i=0;i<lines.length;i++) {
    const m=/^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);if(!m)continue;
    const indent=m[1].length+(lines[i].trimStart().startsWith('- ')?2:0),value=m[2];
    if(value.startsWith('|')) {
      assert(/^\|[-+]?$/.test(value),'unsupported run block style');let j=i+1,body=[];
      for(;j<lines.length;j++) { const l=lines[j];if(l.trim()&&l.match(/^ */)[0].length<=indent)break;body.push(l); }
      const nonempty=body.filter(l=>l.trim());assert(nonempty.length,'empty run block');const n=Math.min(...nonempty.map(l=>l.match(/^ */)[0].length));
      out.push({line:i+1,body:body.map(l=>l.slice(n)).join('\n')});i=j-1;
    } else {
      assert(value&&!/^[>"'&*]/.test(value),'unsupported inline YAML run style');
      out.push({line:i+1,body:value});
    }
  }
  assert(out.length,'no publisher scripts found');return out;
}
export function check(body) {
  // Expressions are data resolved by Actions, never execute them here.
  return spawnSync('bash',['-n'],{input:body.replace(/\$\{\{[\s\S]*?\}\}/g,'EXPRESSION'),encoding:'utf8'});
}
// Negative control: reproduce the exact missing-output-quote defect.
assert.notEqual(check('echo want_version=x >> "$GITHUB_OUTPUT\n').status,0,'must reject original defect');
assert.equal(check('echo want_version=x >> "$GITHUB_OUTPUT"\n').status,0);
let count=0;
for(const name of names)for(const script of scripts(fs.readFileSync(`.github/workflows/${name}.yml`,'utf8'))) {
 const r=check(script.body);assert.equal(r.status,0,`${name}:${script.line}: ${r.error?.message||r.stderr}`);count++;
}
console.log(`PUBLISHER-BASH-SYNTAX-OK scripts=${count} negativeControls=1`);
