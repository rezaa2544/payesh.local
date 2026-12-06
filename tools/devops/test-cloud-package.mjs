// Test the extracted deliverable, not a second build. Synthetic loopback data only.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import net from 'node:net';
import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
import {isolatedEnv} from './run-suite.mjs';
const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
const manifest=JSON.parse(fs.readFileSync(path.join(root,'releases/manifest.json')));
for(const f of manifest.files){const b=fs.readFileSync(path.join(root,f.path));assert.equal(b.length,f.size);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),f.sha256);}
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'payesh-cloud-artifact-'));
const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
const base=`http://127.0.0.1:${port}`,key=crypto.randomBytes(32).toString('base64');let child;
const env={...isolatedEnv(process.env,'node'),HOST:'127.0.0.1',PORT:String(port),NODE_ENV:'test',PAYESH_DATA:scratch,PAYESH_FIELD_KEYS:'synthetic:'+key,PAYESH_PUBLIC_URL:base,PAYESH_TUNNEL_AUTO:'0',PAYESH_DISCOVERY:'0',PAYESH_HOSTING:'0',PAYESH_RELAY:'0',PAYESH_TUNNEL_INGRESS:'0',PAYESH_UPDATE_AUTO_APPLY:'0',PAYESH_MONITOR:'0',PAYESH_OUTBOX_AUTO:'0',PAYESH_LIVE_MS:'0'};
async function stop(){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),5000);await done;clearTimeout(timer);}child=null;}
async function request(route,body,token){const r=await fetch(base+route,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(3000)});return {status:r.status,data:await r.json()};}
async function start(){child=spawn(process.execPath,['--experimental-sqlite','--disable-warning=ExperimentalWarning',path.join(root,'server/index.js')],{cwd:root,env,stdio:'ignore'});for(let n=0;n<150;n++){if(child.exitCode!==null)throw Error('Packaged server exited');try{const r=await request('/api/health');if(r.data.ok===true)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('Packaged server not healthy');}
try{
 await start();const credentials={phone:'09120009998',password:crypto.randomBytes(24).toString('base64url')};
 let r=await request('/api/setup',{...credentials,school_name:'مدرسهٔ مصنوعی بستهٔ ابری',manager_name:'مدیر مصنوعی'});assert.equal(r.data.ok,true);let token=r.data.session.token;
 const denied=await request('/api/v1/pull?collections=announcements');assert.equal(denied.status,401);
 const op={ops:[{uid:'package-test-persistence',collection:'announcements',type:'put',data:{title:'synthetic package test',body:'no school data',date:'2026-12-04'}}]};
 r=await request('/api/sync',op,token);assert.ok(r.data.applied?.length);assert.notEqual(r.data.applied[0].duplicate,true);
 await stop();await start();r=await request('/api/auth/login',credentials);token=r.data.session.token;
 r=await request('/api/sync',op,token);assert.equal(r.data.applied?.[0]?.duplicate,true);
 const report={schema:1,ok:true,version:manifest.version,sourceSHA:process.env.GITHUB_SHA||null,manifestFilesVerified:manifest.files.length,health:true,unauthenticatedDenied:true,syntheticWrite:true,restartPersistence:true,productionDataRead:false};
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');console.log('CLOUD-PACKAGE-ACCEPTANCE-OK');
}finally{await stop();fs.rmSync(scratch,{recursive:true,force:true});}
