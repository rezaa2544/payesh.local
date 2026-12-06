'use strict';
// Real offsite recovery validation, on the data owner machine. Read-only against production.
// Plaintext exists only in an ACL-protected disposable directory; no record content is logged.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 if(process.platform!=='win32'||process.env.PAYESH_DEVOPS_REAL_RECOVERY!=='1')throw Error('Explicit owner-machine recovery authorization required');
 const owner=path.join(process.env.ProgramData||'C:\\ProgramData','Payesh','data');
 const ops=path.join(process.env.ProgramData||'C:\\ProgramData','PayeshDevOps');
 const app=process.env.PAYESH_DEVOPS_APP_ROOT||'C:\\Program Files\\PayeshDataService';
 const rp=require(path.join(app,'server','replica-push.js'));
 const keyBytes=fs.readFileSync(path.join(owner,'replica-key.json'));
 const key=JSON.parse(keyBytes).key;
 const signBytes=fs.readFileSync(path.join(owner,'backup-key.json'));
 const token=fs.readFileSync(path.join(owner,'replica-gh-token'),'utf8').trim();
 const repo=process.env.PAYESH_REPLICA_GH_REPO||'rezaa2544/payesh-replica-offsite';
 const instance=process.env.PAYESH_REPLICA_GH_INSTANCE||'dd9286ad1f5d3ccb';
 if(!/^[-\w.]+\/[-\w.]+$/.test(repo)||!/^[a-f0-9]{16}$/.test(instance))throw Error('Invalid offsite identity');
 const url=`https://api.github.com/repos/${repo}/contents/payesh/replica/${instance}/backup.payesh?ref=main`;
 const r=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('Offsite read failed HTTP '+r.status);
 const container=await r.json();
 if(container.kind!=='payesh-replica-single'||container.v!==2||container.instance!==instance||container.repo!==repo||container.compression!=='gzip')throw Error('Invalid container identity');
 const encrypted=Buffer.from(JSON.stringify(container.envelope));
 const gz=rp.decryptEnvelope(encrypted,Buffer.from(key,'base64')).plain;
 if(hash(gz)!==container.gz_sha256||gz.length!==container.gz_bytes)throw Error('Compressed checksum mismatch');
 const plain=zlib.gunzipSync(gz,{maxOutputLength:64*1024*1024});
 if(hash(plain)!==container.sha256||plain.length!==container.bytes)throw Error('Snapshot checksum mismatch');
 const ageHours=(Date.now()-Date.parse(container.at))/3600000;
 if(!Number.isFinite(ageHours)||ageHours<-.1||ageHours>26)throw Error('Offsite snapshot is stale');
 let wrongKeyRejected=false;try{rp.decryptEnvelope(encrypted,crypto.randomBytes(32));}catch{wrongKeyRejected=true;}
 if(!wrongKeyRejected)throw Error('Wrong-key negative control failed');
 const root=path.join(ops,'drills');fs.mkdirSync(root,{recursive:true});const scratch=fs.mkdtempSync(path.join(root,'restore-'));
 const previous=process.env.PAYESH_DATA;let store;
 try{
  process.env.PAYESH_DATA=scratch;process.env.PAYESH_AUTO_BACKUP='0';process.env.PAYESH_UPDATE_AUTO='0';process.env.PAYESH_REPLICA_AUTO='0';
  fs.writeFileSync(path.join(scratch,'backup-key.json'),signBytes,{mode:0o600,flag:'wx'});
  const mirror=require(path.join(app,'server','mirror.js'));
  const {openStore}=require(path.join(app,'server','db.js'));
  store=openStore(path.join(scratch,'restored.sqlite'));
  const payload=JSON.parse(plain);const expected=Object.values(payload.collections).reduce((n,rows)=>n+rows.length,0);
  if(expected===0)throw Error('Empty recovery is not proof of real backup');
  const verdict=mirror.restore(store,payload,{actor:{role:'manager'},replace:false});
  if(!verdict.ok||verdict.report.rejected||verdict.report.skipped)throw Error('Restore rejected rows or collections');
  const restored=Object.values(verdict.report.restored).reduce((n,v)=>n+v,0);
  if(expected!==restored)throw Error('Restore record count mismatch');
  // Compare every original field, without emitting content. New internal metadata is allowed.
  for(const [name,rows] of Object.entries(payload.collections))for(const original of rows){
   const row=store.get(name,Number(original.id));if(!row)throw Error('Restored row missing');
   for(const [key,value] of Object.entries(original))if(!['_version','_updated_at'].includes(key)&&JSON.stringify(row[key])!==JSON.stringify(value))throw Error('Restored field mismatch');
  }
  if(store.db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('SQLite integrity failed');
  store.setMeta('devops:drill-write',{ok:true});if(!store.getMeta('devops:drill-write').ok)throw Error('Restored database is not writable');
  if(hash(fs.readFileSync(path.join(owner,'replica-key.json')))!==hash(keyBytes)||hash(fs.readFileSync(path.join(owner,'backup-key.json')))!==hash(signBytes))throw Error('Owner key changed during drill');
  const report={schema:1,at:new Date().toISOString(),ok:true,scope:'real-offsite-isolated-restore',ageHours:Math.round(ageHours*100)/100,snapshotSHA256:container.sha256,encryptedContainerSHA256:hash(encrypted),expectedRecords:expected,restoredRecords:restored,wrongKeyRejected,integrity:'ok',restoredWritable:true,sourceDatabaseOpened:false,productionWritesPerformed:false,sourceKeysUnchanged:true,plaintextRemoved:true};
  store.close();store=null;fs.rmSync(scratch,{recursive:true,force:true});
  fs.writeFileSync(path.join(ops,'offsite-restore-current.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{if(store)store.close();fs.rmSync(scratch,{recursive:true,force:true});if(previous===undefined)delete process.env.PAYESH_DATA;else process.env.PAYESH_DATA=previous;}
}
main().catch(()=>{const report={schema:1,at:new Date().toISOString(),ok:false,code:'offsite_restore_unverified',productionWritesPerformed:false};try{fs.writeFileSync(path.join(process.env.ProgramData||'C:\\ProgramData','PayeshDevOps','offsite-restore-current.json'),JSON.stringify(report));}catch{};console.error(JSON.stringify(report));process.exitCode=1;});
