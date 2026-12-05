import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Sealer, x25519Keys, openContainer, verifyFile, status } from '../backup-111.mjs';

export function syntheticRecoveryDrill() {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'payesh-devops-restore-'));
  const canary='SYNTHETIC-'+crypto.randomUUID(),checks=[];
  const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
  const record=(name,fn)=>{fn();checks.push(name);};
  let db;
  try {
    const source=path.join(root,'source.sqlite'),snapshot=path.join(root,'snapshot.sqlite'),restored=path.join(root,'restored.sqlite');
    db=new DatabaseSync(source);db.exec('PRAGMA journal_mode=WAL; CREATE TABLE ops(uid TEXT PRIMARY KEY, tenant TEXT, value TEXT);');
    db.prepare('INSERT INTO ops VALUES(?,?,?)').run('pending-op','synthetic-school-A',canary);
    db.prepare('INSERT INTO ops VALUES(?,?,?)').run('other-op','synthetic-school-B','other');
    db.exec("VACUUM INTO '"+snapshot.replaceAll("'","''")+"'");
    const data=fs.readFileSync(snapshot),keys=x25519Keys();
    const stamp=new Date().toISOString().replaceAll('-','').replaceAll(':','').replace(/\.\d{3}Z$/,'Z');
    const file=path.join(root,'payesh-backup-'+stamp+'.e2b'),fd=fs.openSync(file,'wx',0o600);
    try {
      const sealer=new Sealer(fd,keys.pub,{created_at:new Date().toISOString(),scope:'synthetic'});
      sealer.data(0,data);sealer.finish({created_at:new Date().toISOString(),parts:[{name:'synthetic.sqlite',size:data.length,sha256:digest(data)}]});
    }finally{fs.closeSync(fd);}
    const encrypted=fs.readFileSync(file);
    fs.writeFileSync(file.replace(/\.e2b$/,'.json'),JSON.stringify({size:encrypted.length,sha256:digest(encrypted)}));
    record('plaintext-absent',()=>assert.equal(encrypted.includes(Buffer.from(canary)),false));
    record('verify-encrypted-container',()=>assert.equal(verifyFile(file,keys.priv).decrypted,true));
    record('wrong-key-rejected',()=>assert.throws(()=>openContainer(file,x25519Keys().priv)));
    const tampered=path.join(root,'tampered.e2b'),flipped=Buffer.from(encrypted);flipped[flipped.length-25]^=1;fs.writeFileSync(tampered,flipped);
    record('tampering-rejected',()=>assert.throws(()=>openContainer(tampered,keys.priv)));
    const truncated=path.join(root,'truncated.e2b');fs.writeFileSync(truncated,encrypted.subarray(0,encrypted.length-20));
    record('truncation-rejected',()=>assert.throws(()=>openContainer(truncated,keys.priv)));
    const parts=[];openContainer(file,keys.priv,(part,b)=>{assert.equal(part,0);parts.push(b);});
    fs.writeFileSync(restored,Buffer.concat(parts));
    const restoredDb=new DatabaseSync(restored);
    try {
      record('restored-integrity',()=>assert.equal(restoredDb.prepare('PRAGMA integrity_check').get().integrity_check,'ok'));
      record('pending-operation-preserved',()=>assert.equal(restoredDb.prepare('SELECT value FROM ops WHERE uid=?').get('pending-op').value,canary));
      record('both-synthetic-tenants-preserved',()=>assert.equal(restoredDb.prepare('SELECT count(DISTINCT tenant) n FROM ops').get().n,2));
      record('restored-writable',()=>{restoredDb.prepare('INSERT INTO ops VALUES(?,?,?)').run('after-restore','synthetic-school-A','new');assert.equal(restoredDb.prepare('SELECT count(*) n FROM ops').get().n,3);});
    }finally{restoredDb.close();}
    record('live-source-unchanged',()=>assert.equal(db.prepare('SELECT count(*) n FROM ops').get().n,2));
    record('fresh-backup-healthy',()=>assert.equal(status({dir:root,maxAgeHours:24}).ok,true));
    record('stale-backup-rejected',()=>assert.equal(status({dir:root,maxAgeHours:24,now:Date.now()+48*3600000}).ok,false));
    record('missing-backup-rejected',()=>assert.equal(status({dir:path.join(root,'missing')}).ok,false));
    return {ok:true,scope:'synthetic',checks,productionDataRead:false,productionRestorePerformed:false};
  }finally{if(db)db.close();fs.rmSync(root,{recursive:true,force:true});}
}
