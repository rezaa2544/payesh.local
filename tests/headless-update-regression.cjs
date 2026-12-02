'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-headless-test-'));
const prior = { ...process.env };
let server;
(async () => {
  const before = { 'client/app.js': 'old-ui', 'client/lib/s3mini.js': 'old-lib', 'server/fixture.js': 'old-server' };
  const after = { 'client/app.js': 'new-ui', 'client/lib/s3mini.js': 'new-lib', 'server/fixture.js': 'new-server' };
  const entries = m => Object.entries(m).map(([p, c]) => ({ path: p, sha256: sha(c), size: Buffer.byteLength(c) }));
  fs.mkdirSync(path.join(root, 'releases'), {recursive:true});
  for (const [p,c] of Object.entries(before)) {
    if (p === 'client/app.js') continue; // headless installs do not ship the web UI
    fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true}); fs.writeFileSync(path.join(root,p),c);
  }
  fs.writeFileSync(path.join(root,'releases/manifest.json'), JSON.stringify({version:'1.0.0',files:entries(before)}));
  server = http.createServer((req,res) => {
    const pathname = new URL(req.url,'http://localhost').pathname;
    if (pathname === '/releases/manifest.json') return res.end(JSON.stringify({version:'1.0.1',files:entries(after)}));
    const key = pathname.slice(1);
    if (key in after) return res.end(after[key]);
    res.statusCode=404;res.end();
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  process.env.PAYESH_APP_ROOT=root; process.env.PAYESH_DATA=path.join(root,'data');
  process.env.PAYESH_UPDATE_BASE=`http://127.0.0.1:${server.address().port}/`;
  process.env.PAYESH_HEADLESS='1';
  const update=require(path.join(process.cwd(),'server/update.js'));
  assert.equal(update.isUpdatable('client/app.js'),false,'headless must reject web UI');
  assert.equal(update.isUpdatable('client/index.html'),false);
  assert.equal(update.isUpdatable('client/lib/s3mini.js'),true,'server dependency must update');
  assert.equal(update.isUpdatable('client/lib/index.html'),false,'headless must reject nested HTML');
  assert.equal(update.isUpdatable('client/lib/nested/app.js'),false,'only installed library paths are allowed');
  assert.equal(update.isUpdatable('server/fixture.js'),true);
  assert.equal(update.isUpdatable('client/lib/../../data/x'),false);
  const plan = await update.plan(null,{force:true}); assert.equal(plan.ok,true);
  assert(!plan.changed.some(x=>x.path==='client/app.js'),'plan includes UI');
  assert(plan.changed.some(x=>x.path==='client/lib/s3mini.js' && x.kind==='server'),'library must be a server change');
  assert.equal(plan.needs_restart,true);
  const result=await update.apply(null,{force:true}); assert.equal(result.ok,true,JSON.stringify(result));
  assert(!fs.existsSync(path.join(root,'client/app.js')),'applied web UI');
  assert.equal(fs.readFileSync(path.join(root,'client/lib/s3mini.js'),'utf8'),'new-lib');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'new-server');
  const local = JSON.parse(fs.readFileSync(path.join(root,'releases/manifest.json'),'utf8'));
  local.version = '2.0.0'; fs.writeFileSync(path.join(root,'releases/manifest.json'),JSON.stringify(local));
  const down = await update.plan(null,{force:true});
  assert.equal(down.ok,false); assert.equal(down.error,'downgrade_blocked');
  const rejected = await update.apply(null,{force:true}); assert.equal(rejected.error,'downgrade_blocked');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'new-server');
  const stalePlan = {ok:true,available:true,remote_version:'1.0.1',changed:[{path:'server/fixture.js'}],removed:[]};
  const staleReuse = await update.apply(null,{reuse:{plan:stalePlan,stage:root}});
  assert.equal(staleReuse.error,'downgrade_blocked');
  const badPlan = {ok:true,available:true,remote_version:'3.0.0',changed:[{path:'server/fixture.js'},{path:'client/app.js'}],removed:[]};
  const blocked = await update.apply(null,{reuse:{plan:badPlan,stage:root}});
  assert.equal(blocked.error,'update_not_writable');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'new-server');
  assert(!fs.existsSync(path.join(root,'client/app.js')));
  const changedBasePlan = {...plan, remote_version:'3.0.0', available:true};
  const changedBase = await update.apply(null,{reuse:{plan:changedBasePlan,stage:root}});
  assert.equal(changedBase.error,'stale_plan','staged update must reject a changed local manifest');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'new-server');
  // A locked second server file must roll back an earlier successful write and
  // must not advance the installed manifest.
  fs.writeFileSync(path.join(root,'client/lib/s3mini.js'),'old-lib');
  fs.writeFileSync(path.join(root,'server/fixture.js'),'old-server');
  const originalManifest = JSON.stringify({version:'1.0.0',files:entries(before)});
  fs.writeFileSync(path.join(root,'releases/manifest.json'),originalManifest);
  const originalRename = fs.renameSync;
  let lockInjected = false;
  try {
    fs.renameSync = (from,to) => {
      if (!lockInjected && to === path.join(root,'server/fixture.js')) { lockInjected = true; const e=new Error('synthetic lock'); e.code='EBUSY'; throw e; }
      return originalRename(from,to);
    };
    const failed = await update.apply(null,{force:true});
    assert.equal(failed.ok,false,'a partly blocked update must not succeed');
  } finally { fs.renameSync = originalRename; }
  assert.equal(lockInjected,true);
  assert.equal(fs.readFileSync(path.join(root,'client/lib/s3mini.js'),'utf8'),'old-lib','earlier write must be rolled back');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'old-server');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'releases/manifest.json'),'utf8')).version,'1.0.0');
  // An error during manifest publication must restore both files and the old manifest.
  const originalWrite = fs.writeFileSync;
  let manifestFailure = false;
  try {
    fs.writeFileSync = (target,...args) => {
      if (!manifestFailure && target === path.join(root,'releases/manifest.json')) {
        manifestFailure = true; originalWrite(target,'partial'); const e=new Error('synthetic disk error'); e.code='EIO'; throw e;
      }
      return originalWrite(target,...args);
    };
    const failed = await update.apply(null,{force:true});
    assert.equal(failed.ok,false); assert.equal(failed.rolled_back,true);
  } finally { fs.writeFileSync = originalWrite; }
  assert.equal(manifestFailure,true);
  assert.equal(fs.readFileSync(path.join(root,'client/lib/s3mini.js'),'utf8'),'old-lib');
  assert.equal(fs.readFileSync(path.join(root,'server/fixture.js'),'utf8'),'old-server');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'releases/manifest.json'),'utf8')).version,'1.0.0');
  process.env.PAYESH_HEADLESS='0'; assert.equal(update.isUpdatable('client/app.js'),true,'regular server may update UI');
  fs.mkdirSync(path.join(root,'client'),{recursive:true});
  fs.writeFileSync(path.join(root,'client/app.js'),'old-ui');
  fs.writeFileSync(path.join(root,'releases/manifest.json'),originalManifest);
  let uiLock = false;
  try {
    fs.renameSync = (from,to) => {
      if (!uiLock && to === path.join(root,'client/app.js')) { uiLock=true; const e=new Error('synthetic denied');e.code='EACCES';throw e; }
      return originalRename(from,to);
    };
    const applied = await update.apply(null,{force:true});
    assert.equal(applied.ok,true,JSON.stringify(applied));
  } finally { fs.renameSync=originalRename; }
  assert.equal(uiLock,true);
  assert.equal(fs.readFileSync(path.join(root,'data/app/app.js'),'utf8'),'new-ui','server reads the overlay relative to client/');
  assert.equal(fs.existsSync(path.join(root,'data/app/client/app.js')),false,'must not use the old incorrect overlay path');
  console.log('HEADLESS-UPDATE-REGRESSION-OK');
})().catch(e=>{console.error('HEADLESS-UPDATE-FAIL',e.stack);process.exitCode=1;}).finally(()=>{if(server)server.close();process.env=prior;fs.rmSync(root,{recursive:true,force:true});});
