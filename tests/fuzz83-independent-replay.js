'use strict';
// Standalone probe: real sync + isolated SQLite, loading only the oracle function
// from current source plus a historical-rule mutant. No product files or school data are changed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const {openStore} = require(root + '/server/db');
const sync = require(root + '/server/sync');
function loadOracle(source) {
  const first = source.indexOf('const SPEC =');
  const end = source.indexOf('/* server response → outcome label', first);
  assert(first >= 0 && end > first, 'oracle boundaries not found');
  return vm.runInNewContext(source.slice(first, end) + '\nmakeOracle', {});
}
const newSrc = fs.readFileSync(root + '/tests/convergence-fuzz-83.js','utf8');
// Negative control models the historical oracle's absent-record error.
// It is never substituted into product code or the baseline test.
const currentRule = 'if (c.serverAbsent) return !r || r.deleted;';
assert.equal(newSrc.split(currentRule).length, 2, 'current rule must exist exactly once');
const mutantSrc = newSrc.replace(currentRule, 'if (c.serverAbsent) return false;');
const oldFactory = loadOracle(mutantSrc), currentFactory = loadOracle(newSrc);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'payesh-oracle-probe-'));
const store = openStore(path.join(tmp,'probe.sqlite'));
try {
 const user = store.insert('users',{name:'synthetic', role:'manager',active:true});
 const actor = {user,role:'manager',device:null};
 function push(op,key,device='d1') {return sync.push(store,actor,{ops:[op],idempotency_key:key},{device_id:device});}
 const grade=(uid,id,base,score=18)=>({uid,collection:'grades',type:'put',id,data:{student_id:1,subject_id:2,term:1,score,note:'',teacher_note:''},base_version:base});
 const absent = grade('abs-op',91001,3); const old=oldFactory(), now=currentFactory();
 const a1=push(absent,'abs-key');old.batch('abs-key',[absent]);now.batch('abs-key',[absent]);
 assert.equal(a1.conflicts.length,1); const a2=push(absent,'abs-key');
 const old2=old.batch('abs-key',[absent]), now2=now.batch('abs-key',[absent]);
 assert.equal(a2.replayed,true); assert.equal(old2.replayed,false); assert.equal(now2.replayed,true);
 assert.deepEqual(a2.conflicts,a1.conflicts); assert.equal(a2.applied.length,0);
 console.log('ABSENT retry: server=true, historical-rule negative control=false (detected); current oracle=true; conflict response unchanged');
 const create=grade('abs-create',91001,0,10);assert.equal(push(create,'create','d2').applied.length,1);now.batch('create',[create]);
 const a3=push(absent,'abs-key');const n3=now.batch('abs-key',[absent]);assert.notEqual(a3.replayed,true);assert.equal(n3.replayed,false);assert.equal(a3.conflicts.length,1);
 console.log('AFTER CREATE: same receipt reprocessed, server/current oracle agree');
 const n2=currentFactory();const seed=grade('deleted-seed',91002,0,10);assert.equal(push(seed,'deleted-seed').applied.length,1);n2.batch('deleted-seed',[seed]);
 const del={uid:'deleted-del',collection:'grades',type:'del',id:91002,data:{},base_version:1};assert.equal(push(del,'deleted-del').applied.length,1);n2.batch('deleted-del',[del]);
 const stale=grade('deleted-stale',91002,2);const d1=push(stale,'deleted-key');n2.batch('deleted-key',[stale]);assert.equal(d1.conflicts.length,1);
 const d2=push(stale,'deleted-key');const dn=n2.batch('deleted-key',[stale]);assert.equal(d2.replayed,true);assert.equal(dn.replayed,true);assert.deepEqual(d2.conflicts,d1.conflicts);
 const revive=grade('deleted-revive',91002,0,14);assert.equal(push(revive,'deleted-revive','d2').rejected.length,1);n2.batch('deleted-revive',[revive]);assert.equal(push(stale,'deleted-key').replayed,true);assert.equal(n2.batch('deleted-key',[stale]).replayed,true);
 console.log('TOMBSTONE: stable conflict replay; recreation rejected; server/current oracle agree');
 console.log('PASS independent probe; historical-rule negative control detected, not evidence of product data loss');
} finally { if (store.close) store.close();fs.rmSync(tmp,{recursive:true,force:true}); }
