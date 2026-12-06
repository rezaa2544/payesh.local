'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(process.env.ProgramData||'C:\\ProgramData','PayeshDevOps','staging');
if(process.platform!=='win32'||!fs.existsSync(root))throw Error('Dedicated Windows staging required');
const url='http://127.0.0.1:19737';
async function request(route,body,token){const r=await fetch(url+route,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});return {status:r.status,data:await r.json()};}
(async()=>{
 const health=await request('/api/health');if(health.data.ok!==true)throw Error('Staging health failed');
 const state=await request('/api/setup/state');const file=path.join(root,'synthetic-credentials.json');let credentials,auth;
 if(state.data.needs_setup){
  credentials={phone:'09120009999',password:crypto.randomBytes(24).toString('base64url')};
  auth=await request('/api/setup',{...credentials,school_name:'مدرسهٔ کاملاً مصنوعی دواپس',manager_name:'مدیر مصنوعی دواپس'});
  if(!auth.data.ok)throw Error('Synthetic setup failed');fs.writeFileSync(file,JSON.stringify(credentials),{flag:'wx'});
 }else{credentials=JSON.parse(fs.readFileSync(file));auth=await request('/api/auth/login',credentials);}
 const token=auth.data.session?.token;if(!token)throw Error('Synthetic authentication failed');
 const denied=await request('/api/v1/pull?collections=announcements');if(denied.status!==401)throw Error('Unauthenticated staging access permitted');
 const first=await request('/api/sync',{ops:[{uid:'devops-staging-persistence-v1',collection:'announcements',type:'put',data:{title:'فقط دادهٔ مصنوعی دواپس',body:'ماندگاری در راه‌اندازی مجدد',date:'2026-12-04'}}]},token);
 if(!first.data.applied?.length)throw Error('Synthetic write failed');
 const wasDuplicate=first.data.applied[0].duplicate===true;
 const duplicate=await request('/api/sync',{ops:[{uid:'devops-staging-persistence-v1',collection:'announcements',type:'put',data:{title:'نباید دوباره ثبت شود'}}]},token);
 if(duplicate.data.applied?.[0]?.duplicate!==true)throw Error('Idempotency failed');
 const report={schema:1,at:new Date().toISOString(),ok:true,health:true,authenticated:true,unauthenticatedDenied:true,idempotent:true,persistedFromPriorProcess:wasDuplicate,syntheticOnly:true,productionDataRead:false};
 fs.writeFileSync(path.join(root,'acceptance-current.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(()=>{console.error('STAGING-ACCEPTANCE-FAILED');process.exitCode=1;});
