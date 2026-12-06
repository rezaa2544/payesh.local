import './check-publisher-shell.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const p='.github/workflows/devops-assurance.yml',s=fs.readFileSync(p,'utf8');
assert(!/^\s+paths(?:-ignore)?:/m.test(s),'central gate must not have path filters');
assert(/name: DevOps \/ required/.test(s),'stable required check name');
assert(/if: always\(\)\s+needs: \[suites, postgres\]/.test(s),'final job must always evaluate dependencies');
assert(s.includes('test "$SUITES_RESULT" = success')&&s.includes('test "$PG_RESULT" = success'),'reject non-success dependencies');
assert(!/\bsecrets\.|secrets: inherit|pull_request_target|contents: write|runs-on: self-hosted/.test(s),'untrusted test code must not receive secrets/write access/personal runner');
for(const m of s.matchAll(/uses:\s*([^\s]+)@([^\s]+)/g))assert(/^[a-f0-9]{40}$/.test(m[2]),'pin every action by full SHA');
for(const m of s.matchAll(/uses: actions\/checkout@[\s\S]*?with:\s*\n\s+persist-credentials: (\w+)/g))assert.equal(m[1],'false');
assert(s.includes('node tools/devops/gate.mjs .devops-receipts "$GITHUB_SHA"'),'verify actual commit');
const policy=JSON.parse(fs.readFileSync('config/devops/policy.json'));
assert.equal(policy.versionChangesAllowed,false);
const ops=fs.readFileSync('.github/workflows/devops-operations.yml','utf8');
assert(!/pull_request_target|contents: write|secrets: inherit/.test(ops),'operations must not be a privileged PR executor');
for(const m of ops.matchAll(/uses:\s*([^\s]+)@([^\s]+)/g))assert(/^[a-f0-9]{40}$/.test(m[2]),'pin operations actions');
const notify=ops.split('  notify:')[1]?.split('  weekly-recovery:')[0];
assert(notify&&!notify.includes('actions/checkout'),'secret-bearing alert job must not checkout code');
assert(notify.includes("github.ref == 'refs/heads/main'"),'alert job restricted to main');
assert(ops.includes('if: github.ref == \'refs/heads/main\''),'schedule is main-only');
console.log('DEVOPS-WORKFLOW-AUDIT-OK');
for(const name of ['owner-native-publish','school-native-publish','win32-publish','web-app-publish']){
 const body=fs.readFileSync(`.github/workflows/${name}.yml`,'utf8');
 assert(body.includes('environment: devops-production'),'publisher must use protected production environment');
 assert(body.includes('node tools/devops/wait-release.mjs'),'publisher must use same-SHA central admission');
 assert(body.indexOf('node tools/devops/wait-release.mjs')<body.indexOf('uses: actions/download-artifact@'),'admission before artifact use or any write');
}
for(const name of ['native-client','win32-edition'])assert(!/^\s+paths(?:-ignore)?:/m.test(fs.readFileSync(`.github/workflows/${name}.yml`,'utf8')),'required build must not disappear due to path filters');

const downloads=fs.readFileSync('.github/workflows/downloads-page.yml','utf8');
assert(downloads.includes('node tools/devops/wait-release.mjs'),'downloads metadata writer also requires release admission');
assert(downloads.indexOf('node tools/devops/wait-release.mjs')<downloads.indexOf('gh release'),'admission before metadata mutation');
const web=fs.readFileSync('.github/workflows/web-app-publish.yml','utf8');
assert(web.includes('test "$(git rev-parse HEAD)" = "$sha"'),'browser publisher refuses source/artifact race');

const cloud=fs.readFileSync('.github/workflows/data-service-publish.yml','utf8');
assert(cloud.includes('needs: [package]')&&cloud.includes('environment: devops-production'));
assert(cloud.includes('node tools/devops/test-cloud-package.mjs'),'cloud deliverable must be tested after extraction');
assert(cloud.indexOf('node tools/devops/wait-release.mjs')<cloud.indexOf('uses: actions/download-artifact@'));
assert(!cloud.includes('secrets: inherit'),'cloud tests do not inherit credentials');

assert(web.includes('Number.isSafeInteger(v.build_number)'),'publisher refuses absent web build identity');
assert(web.includes('node tools/devops/verify-pages-credential.mjs'),'persistent provider credential must be verified before deploy');
assert(cloud.includes('cmp manifest.json ../version-existing/manifest.json'),'ops-only archives must retain identical product manifest');
assert(cloud.includes('v$version-build.${GITHUB_SHA:0:12}'),'separate immutable archive for same-version ops revision');
