'use strict';
// Synthetic server-only scope profile. Never a capacity estimate or UI measurement.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.PERF_AUDIT_ROOT||path.resolve(__dirname,'..');
const {openStore}=require(path.join(root,'server/db')),sync=require(path.join(root,'server/sync'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scope-perf-230-')),store=openStore(path.join(dir,'db.sqlite'));
try{
 store.withWriteTx(()=>{for(let c=1;c<=12;c++)store.insert('classes',{name:'مصنوعی '+c,grade:'10'},{id:c});for(let n=1;n<=350;n++)store.insert('users',{role:'student',active:true,class_id:1+(n%12)},{id:n});store.insert('users',{role:'teacher',name:'دبیر مصنوعی',active:true},{id:1001});store.insert('schedule',{class_id:1,teacher_id:1001});});
 const actor={user:store.get('users',1001),role:'teacher',device:{id:'synthetic-scope-device'}};
 const params={since:new Date(Date.now()+1000).toISOString(),since_id:0,collections:'attendance,grades,users,classes'};
 params.scope_version=sync.pull(store,actor,params).scope.version;
 let allReads=0;const all=store.all.bind(store);store.all=(...args)=>{allReads++;return all(...args);};
 const samples=[];for(let i=0;i<20;i++)sync.pull(store,actor,params);allReads=0;const cpu0=process.cpuUsage();
 for(let i=0;i<1000;i++){const t=performance.now();sync.pull(store,actor,params);samples.push(performance.now()-t);}
 const cpu=process.cpuUsage(cpu0);samples.sort((a,b)=>a-b);
 console.log(JSON.stringify({schema:1,scope:'synthetic-server-only',node:process.version,samples:samples.length,students:350,classes:12,teacherCount:1,collections:params.collections,allTableReads:allReads,p50_ms:samples[500],p95_ms:samples[950],p99_ms:samples[990],cpu_ms:(cpu.user+cpu.system)/1000,rss:process.memoryUsage().rss}));
}finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
