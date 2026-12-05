import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const allowed=new Set(['app.payeshschool.ir','relay.payeshschool.ir','monitor.payeshschool.ir']);
export async function probe(config,{fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 if(config.schema!==1||!Number.isInteger(config.attempts)||config.attempts<1||config.attempts>3||!Number.isInteger(config.timeoutMs)||config.timeoutMs<100||config.timeoutMs>30000||!Array.isArray(config.targets)||!config.targets.length)throw new Error('invalid probe policy');
 for(const t of config.targets){const u=new URL(t.url);if(u.protocol!=='https:'||!allowed.has(u.hostname)||u.username||u.password||u.search||u.hash||!['http','version','health'].includes(t.kind))throw new Error('probe target not allowed');}
 const checks=[];
 for(const t of config.targets){
  let ok=false,code='unreachable',status=0;const started=Date.now();let attempts=0;
  while(!ok&&attempts<config.attempts){
   attempts++;
   try{
    const r=await fetcher(t.url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(config.timeoutMs),headers:{'User-Agent':'Payesh-DevOps-ReadOnly-Probe'}});status=r.status;ok=status===200;code=ok?'ok':'http_status';
    if(ok&&t.kind!=='http'){
     const text=await r.text();if(text.length>65536)throw new Error('oversized');const data=JSON.parse(text);
     ok=t.kind==='health'?data.ok===true:typeof data.version==='string'&&/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(data.version);code=ok?'ok':('invalid_'+t.kind);
    }else{await r.body?.cancel();}
   }catch{ok=false;code='request_or_schema_failed';}
   if(!ok&&attempts<config.attempts)await sleep(1000);
  }
  checks.push({name:t.name,ok,code,status,attempts,ms:Date.now()-started});
 }
 return {schema:1,at:new Date().toISOString(),ok:checks.every(c=>c.ok),scope:'public-read-only',checks};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const config=JSON.parse(fs.readFileSync(new URL('../../config/devops/health-targets.json',import.meta.url)));const r=await probe(config);const out=process.argv[2]||'devops-public-health.json';fs.writeFileSync(out,JSON.stringify(r,null,2)+'\n');console.log(JSON.stringify(r));process.exitCode=r.ok?0:1;}catch{console.error('DEVOPS-PROBE-FAILED invalid configuration or probe execution');process.exitCode=1;}
}
