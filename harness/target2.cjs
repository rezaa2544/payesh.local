'use strict';
/* هارنس ۲ (بازطراحی به دستور مالک ۲۰۲۶-۱۲-۰۷): رلهٔ TLS چندپردازه‌ای —
   هر کارگر cluster درگاه خودش (8443+k) دارد و TLS termination روی همهٔ
   هسته‌ها پخش می‌شود؛ گلوگاه تک‌پردازه‌ایِ رلهٔ نسخهٔ قبل حذف شد.
   شکل‌دهی (rtt/mbps) در هر کارگر: mbps هر کارگر = کل/K (جمع ≈ کل).
   مدیریت مدارس و control:9000 در پردازهٔ اصلی می‌ماند. */
const fs=require('fs'),http=require('http'),https=require('https'),path=require('path'),cp=require('child_process'),cluster=require('cluster'),crypto=require('crypto');
const ROOT='/labdata',RELAY_WORKERS=+(process.env.RELAY_WORKERS||4);
const env={...process.env,HOST:'127.0.0.1',PAYESH_HEADLESS:'1',PAYESH_HOSTING:'0',PAYESH_LOG:'0',PAYESH_AUTO_BACKUP:'0',PAYESH_UPDATE_AUTO:'0',PAYESH_RELEASE_INFO:'0',PAYESH_CLOUD_AUTO:'0',PAYESH_OUTBOX_AUTO:'0',PAYESH_MIRROR:'0',PAYESH_REPLICA_PUSH:'0',PAYESH_DISCOVERY:'0',PAYESH_NO_RESTART:'1',PAYESH_ACCESS_TTL_MIN:'1440'};
if(!cluster.isPrimary){
  /* ── کارگر رله: فقط پروکسی ── */
  const k=+process.env.RELAY_K, sleep=x=>new Promise(r=>setTimeout(r,x));
  let mode={rtt:0,mbps:0,share:1},upAt=0,downAt=0;
  process.on('message',m=>{if(m&&m.mode){mode=m.mode;upAt=downAt=0;}});
  function shape(bytes,dir){const now=performance.now(),key=dir==='up'?'u':'d';let t=dir==='up'?upAt:downAt;const mbps=mode.mbps?mode.mbps*mode.share:0;const wait=Math.max(now,t);const end=wait+(mbps?bytes*8/(mbps*1000):0);if(dir==='up')upAt=end;else downAt=end;return Math.max(0,end-now);}
  https.createServer({key:fs.readFileSync('/harness/key.pem'),cert:fs.readFileSync('/harness/cert.pem')},async(req,res)=>{
    const m=/^\/s\/(\d+)(\/.*)$/.exec(req.url);if(!m){res.writeHead(404);res.end();return;}
    const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks);
    await sleep(shape(body.length+450,'up')+mode.rtt/2);
    const opts={host:'127.0.0.1',port:10000+(+m[1]),path:m[2],method:req.method,headers:{...req.headers,host:'localhost','x-forwarded-for':'198.18.'+(+m[1])+'.'+(k+1)}};delete opts.headers.connection;
    const q=http.request(opts,r=>{let closed=false;res.on('close',()=>{closed=true;q.destroy();r.destroy();});res.writeHead(r.statusCode,r.headers);let chain=Promise.resolve(),first=true;r.on('data',c=>{r.pause();chain=chain.then(async()=>{const extra=first?mode.rtt/2:0;first=false;await sleep(shape(c.length,'down')+extra);if(!closed)res.write(c);r.resume();});});r.on('end',()=>chain.then(()=>{if(!closed)res.end()}));r.on('error',()=>res.destroy());});
    q.on('error',e=>{if(!res.headersSent)res.writeHead(502);res.end();});
    req.on('aborted',()=>q.destroy());q.end(body);
  }).listen(8443+k,'127.0.0.1',()=>{console.log('RELAY_WORKER_READY '+k);});
  return;
}
/* ── پردازهٔ اصلی: مدارس + control ── */
const children=new Map();
const manifest={node:process.version,package:JSON.parse(fs.readFileSync('/app/package.json')),hashes:{}};for(const f of ['index.js','db.js','sync.js','hosting.js','events.js','policy.js'])manifest.hashes[f]=crypto.createHash('sha256').update(fs.readFileSync('/app/server/'+f)).digest('hex');delete manifest.package.scripts;delete manifest.package.devDependencies;fs.writeFileSync(ROOT+'/source.json',JSON.stringify(manifest,null,2));
if(!fs.existsSync(ROOT+'/template/fixture.json'))cp.execFileSync(process.execPath,['/harness/seed.cjs',ROOT+'/template'],{env,stdio:'inherit'});
const fixture=JSON.parse(fs.readFileSync(ROOT+'/template/fixture.json'));
let mode={rtt:0,mbps:0},upAt=0,downAt=0,net={up:0,down:0,requests:0};
const sleep=x=>new Promise(r=>setTimeout(r,x));
async function start(n){for(const [i,v]of children)if(i>=n){v.kill('SIGTERM');children.delete(i);}await sleep(500);for(let i=0;i<n;i++){if(children.has(i))continue;const dir=ROOT+'/school-'+i;fs.mkdirSync(dir,{recursive:true});if(!fs.existsSync(dir+'/payesh.sqlite'))fs.copyFileSync(ROOT+'/template/payesh.sqlite',dir+'/payesh.sqlite');const log=fs.openSync(ROOT+'/school-'+i+'.log','a');let c=cp.spawn(process.execPath,['--max-old-space-size=384','/app/server/index.js'],{env:{...env,PAYESH_DATA:dir,PORT:String(10000+i)},stdio:['ignore',log,log]});children.set(i,c);c.once('exit',(code,signal)=>console.log(JSON.stringify({child_exit:i,code,signal})));for(let j=0;j<100;j++){try{await new Promise((r,e)=>http.get('http://127.0.0.1:'+(10000+i)+'/api/health',x=>{x.resume();x.on('end',r)}).on('error',e));break;}catch(e){await sleep(100);if(j===99)throw Error('start timeout '+i);}}}return {schools:children.size};}
function stats(){let rss=0,cpu=0;let procs=[];for(const[i,c]of children){try{let txt=fs.readFileSync('/proc/'+c.pid+'/stat','utf8').split(')')[1].trim().split(/\s+/);let cMs=(+txt[11]+ +txt[12])*10;let r=+(fs.readFileSync('/proc/'+c.pid+'/status','utf8').match(/VmRSS:\s+(\d+)/)||[0,0])[1]*1024;rss+=r;cpu+=cMs;procs.push({i,pid:c.pid,rss:r,cpu_ms:cMs});}catch(e){}}let cg={};for(const f of ['memory.current','memory.peak','memory.events','memory.stat','cpu.stat','cpu.max']){try{cg[f]=fs.readFileSync('/sys/fs/cgroup/'+f,'utf8')}catch(e){}}return {at:Date.now(),rss,cpu_ms:cpu,procs,net:{...net},mode:{...mode,relay_workers:RELAY_WORKERS},cgroup:cg};}
const ctl=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://x');let o;if(u.pathname==='/start')o=await start(+u.searchParams.get('n'));else if(u.pathname==='/fixture')o=fixture;else if(u.pathname==='/stats')o=stats();else if(u.pathname==='/mode'){mode={rtt:+u.searchParams.get('rtt')||0,mbps:+u.searchParams.get('mbps')||0};for(const w of Object.values(cluster.workers))w.send({mode:{...mode,share:1/RELAY_WORKERS}});net={up:0,down:0,requests:0};o={...mode,relay_workers:RELAY_WORKERS};}else if(u.pathname==='/backup'){const n=children.size,t=performance.now();let bytes=0;for(let i=0;i<n;i++){const script=`const{DatabaseSync,backup}=require('node:sqlite');(async()=>{let d=new DatabaseSync(${JSON.stringify(ROOT+'/school-'+i+'/payesh.sqlite')});await backup(d,${JSON.stringify(ROOT+'/backup-'+i+'.sqlite')});d.close()})().catch(e=>{console.error(e);process.exit(1)})`;await new Promise((r,e)=>{let c=cp.spawn(process.execPath,['-e',script],{stdio:'ignore'});c.on('exit',x=>x?e(Error('backup '+x)):r())});bytes+=fs.statSync(ROOT+'/backup-'+i+'.sqlite').size;}o={schools:n,ms:performance.now()-t,bytes};}else if(u.pathname==='/disk'){let total=0;for(const i of children.keys()){let d=ROOT+'/school-'+i;for(const f of fs.readdirSync(d))if(fs.statSync(d+'/'+f).isFile())total+=fs.statSync(d+'/'+f).size;}o={bytes:total};}else{o={error:'not_found'};res.statusCode=404;}res.setHeader('content-type','application/json');res.end(JSON.stringify(o));}catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}));}}).listen(9000,'127.0.0.1');
let ready=0;for(let k=0;k<RELAY_WORKERS;k++){cluster.fork({RELAY_K:k});}
cluster.on('message',(w,m)=>{if(m==='ready')ready++;});
const waitReady=setInterval(()=>{if(ready>=RELAY_WORKERS){clearInterval(waitReady);console.log('CAPACITY_TARGET2_READY workers='+RELAY_WORKERS);}},200);
setTimeout(()=>{console.log('CAPACITY_TARGET2_READY_TIMEOUT');},20000);
process.on('SIGTERM',()=>{for(const c of children.values())c.kill('SIGTERM');for(const w of Object.values(cluster.workers))w.kill();setTimeout(()=>process.exit(0),500)});
