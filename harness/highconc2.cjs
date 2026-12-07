'use strict';
/* هارنس ۲ (بازطراحی به دستور مالک ۲۰۲۶-۱۲-۰۷): رانندهٔ توزیع‌شده —
   W پردازهٔ کارگر، هر یک سهمی از کلاینت‌های SSE/پول را می‌راند و
   تأخیرهای خام را به primary می‌دهد؛ p95 نهایی روی کل جمع محاسبه می‌شود
   (نه میانگینِ p95ها). درگاه‌های رله round-robin بین کارگرها. */
const fs=require('fs'),https=require('https'),zlib=require('zlib'),cp=require('child_process');
const OUT='/results';fs.mkdirSync(OUT,{recursive:true});
const W=+(process.env.DRIVER_WORKERS||2),PORTS=(process.env.RELAY_PORTS||'8443,8444,8445,8446').split(',').map(Number);
const quant=(a,p)=>{if(!a.length)return null;let x=[...a].sort((a,b)=>a-b);return +x[Math.min(x.length-1,Math.floor(x.length*p))].toFixed(2)};
const summarize=a=>({count:a.length,p50:quant(a,.5),p95:quant(a,.95),p99:quant(a,.99),max:a.length?+Math.max(...a).toFixed(2):null});
if(process.env.DRIVER_SLICE){
  /* ── کارگر راننده ── */
  const slice=JSON.parse(process.env.DRIVER_SLICE);const P=+process.env.DRIVER_P;
  const agent=new https.Agent({keepAlive:true,maxSockets:4096,maxFreeSockets:64,rejectUnauthorized:false});
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  /* شناسهٔ یکتای ران: uid/کلید idempotency نباید بین ران‌ها تکرار شود —
     پاسخِ replay (تکرار کلید) بدون نوشتن و بدون رویداد برمی‌گردد و کل
     سنجه‌ها را کور می‌کند (درس ران B). */
  const RUNID=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  let seq=80000000+P*10000000;
  function control(p){return new Promise((resolve,reject)=>http_get_json('http://127.0.0.1:9000'+p).then(resolve,reject));}
  function http_get_json(u){return new Promise((resolve,reject)=>{const q=require('http').get(u,r=>{let a=[];r.on('data',c=>a.push(c));r.on('end',()=>{try{const j=JSON.parse(Buffer.concat(a));r.statusCode===200?resolve(j):reject(Error(JSON.stringify(j)))}catch(e){reject(e)}})}).on('error',reject);});}
  function api(s,u,p,body,timeout=15000,port){let raw=body===undefined?null:Buffer.from(JSON.stringify(body)),t=performance.now();return new Promise(resolve=>{const q=https.request({host:'127.0.0.1',port:port??PORTS[(seq+P)%PORTS.length],path:'/s/'+s+p,method:raw?'POST':'GET',agent,headers:{authorization:'Bearer '+u.token,'content-type':'application/json','accept-encoding':'gzip',...(raw?{'content-length':raw.length}:{})}},r=>{let a=[],bytes=0;r.on('data',c=>{a.push(c);bytes+=c.length});r.on('end',()=>{let b=Buffer.concat(a),j=null;try{if(r.headers['content-encoding']==='gzip')b=zlib.gunzipSync(b);j=JSON.parse(b)}catch(e){}resolve({ms:performance.now()-t,status:r.statusCode,j,bytes,up:(raw?.length||0)+450})});r.on('error',()=>resolve({ms:performance.now()-t,status:0,bytes,up:raw?.length||0}));});q.setTimeout(timeout,()=>q.destroy(Error('timeout')));q.on('error',e=>resolve({ms:performance.now()-t,status:0,error:e.message,bytes:0,up:raw?.length||0}));if(raw)q.write(raw);q.end();});}
  (async()=>{
    const rec={worker:P,kind:'activity_slice',profile:slice.profile,clients:slice.count,writers:0,statuses:{},errors:{},lat:{},sse:{wanted:0,opened:0,rejected:0,changes:0,disconnects:0},up:0,down:0,ops_applied:0,ops_expected:0,coalesced_reads:0,scheduled:0,dropped:0,max_inflight:0,raw:{firstChunks:[]}};
    const fixture=await control('/fixture');
    const base=slice.profile.startsWith('staff')?fixture.staff:[...fixture.staff,...fixture.students,...fixture.parents];
    let fraction=slice.profile==='all-100pct'?1:.2;
    /* هم‌ترازی با اصلی: معیارِ «کلِ ثابت» + برش به همان سهم — وگرنه نگاشت
       ix→(مدرسه،کاربر) در کارگر با اصلی نمی‌خواند و بار روی مدرسهٔ اول می‌ریزد. */
    const want=+(process.env.CLIENTS_TOTAL||0);
    if(want)fraction=Math.min(1,want/(slice.n*base.length));
    const cand=base.filter((_,i)=>i<45?slice.profile.startsWith('staff')?i<Math.ceil(45*fraction):true:(i%5===0));
    let selected=cand.slice(0,Math.max(1,Math.round(fraction*base.length)));
    const users=[];for(let ix=slice.sliceStart;ix<slice.sliceStart+slice.count;ix++){const s=Math.floor(ix/selected.length),i=ix%selected.length;users.push({s,u:selected[i],since:new Date().toISOString(),cursorId:'',next:performance.now()+300000});}
    let stop=false,pending=0,tasks=new Set(),streams=[],lats={},latsT={};const record=(name,r)=>{(lats[name]??=[]).push(r.ms);(latsT[name]??=[]).push(performance.now()-t0);rec.statuses[r.status]=(rec.statuses[r.status]||0)+1;rec.up+=r.up;rec.down+=r.bytes;if(![200,304].includes(r.status)||r.j?.ok===false)rec.errors[name+':'+r.status+':'+(r.j?.error||r.error||'')]=(rec.errors[name+':'+r.status+':'+(r.j?.error||r.error||'')]||0)+1;if(r.j?.rejected?.length)rec.errors['rejected_ops']=(rec.errors.rejected_ops||0)+r.j.rejected.length;};
    function task(fn){if(stop)return;rec.scheduled++;if(pending>=2048){rec.dropped++;return;}pending++;rec.max_inflight=Math.max(rec.max_inflight,pending);let p=fn().catch(e=>{rec.errors.exception=(rec.errors.exception||0)+1}).finally(()=>{pending--;tasks.delete(p)});tasks.add(p);}
    function read(d,cols='attendance,grades,announcements,homework'){if(d.busy){rec.coalesced_reads++;d.again=true;return;}task(async()=>{d.busy=true;let q='/api/v1/pull?collections='+cols+'&since='+encodeURIComponent(d.since)+(d.cursorId?'&since_id='+d.cursorId:'');let r=await api(d.s,d.u,q);record('delta_pull',r);if(r.status===200&&r.j?.ok){if(r.j.more){d.since=r.j.next_since;d.cursorId=r.j.next_id;d.again=true;}else{d.since=r.j.server_time;d.cursorId='';}}d.busy=false;if(d.again&&!stop){d.again=false;read(d,cols)}});}
    function sse(d){rec.sse.wanted++;const port=PORTS[(rec.sse.wanted+P*7)%PORTS.length];const q=https.request({host:'127.0.0.1',port,path:'/s/'+d.s+'/api/v1/events',agent:false,rejectUnauthorized:false,headers:{authorization:'Bearer '+d.u.token}},r=>{if(r.statusCode!==200){rec.sse.rejected++;r.resume();return;}rec.sse.opened++;let buf='';r.on('data',c=>{rec.down+=c.length;if(rec.raw&&rec.raw.firstChunks&&rec.raw.firstChunks.length<3)rec.raw.firstChunks.push(d.s+':'+c.toString().slice(0,60).replace(/\n/g,'|'));buf+=c.toString();let pos;while((pos=buf.indexOf('\n\n'))>=0){let msg=buf.slice(0,pos);buf=buf.slice(pos+2);if(msg.includes('event: change')){rec.sse.changes++;if(!stop)read(d);}}});r.on('end',()=>{if(!stop)rec.sse.disconnects++});r.on('error',()=>{if(!stop)rec.sse.disconnects++});});q.on('error',()=>{if(!stop)rec.sse.disconnects++});q.end();streams.push(q);}
    for(let i=0;i<users.length;i+=25){for(const d of users.slice(i,i+25))sse(d);await sleep(15);}
    await sleep(1500);
    const t0=performance.now();
    const start=t0,end=start+slice.secs*1000;let writeAt=0,w=0;const writerShare=slice.writerEveryMs;
    while(performance.now()<end){let now=performance.now();
      for(const d of users){if(now>=d.next){d.next=now+300000;read(d);}}
      if(slice.canWrite&&now>=writeAt){writeAt=now+writerShare;let s=w%slice.n,ti=1+(Math.floor(w/slice.n)%35),u=fixture.staff[ti],classid=fixture.classes[ti%fixture.classes.length];let roster=fixture.students.filter(x=>x.class_id===classid),ops=roster.map(x=>({uid:'cap-'+slice.profile+'-'+RUNID+'-'+(++seq),type:'put',collection:'attendance',data:{student_id:x.id,class_id:classid,date:'2026-12-03',status:'present',note:'synthetic '+seq,school_id:1}}));rec.ops_expected+=ops.length;task(async()=>{const r=await api(s,u,'/api/sync',{ops,idempotency_key:'req-'+RUNID+'-'+(++seq)});record('push_batch',r);rec.ops_applied+=(r.j?.applied||[]).length;});w++;}
      await sleep(50);}
    stop=true;for(const q of streams)q.destroy();await Promise.allSettled([...tasks]);
    rec.actual_ms=performance.now()-start;
    /* سنجهٔ گرم: فقط پول‌های پس از WARM_MS (حالت پایدار، دور از سردِ آغازین) */
    const WARM_MS=+(process.env.WARM_MS||60000);
    for(const[k,v]of Object.entries(lats)){
      rec.raw[k]=v.map(x=>+x.toFixed(2));
      const warm=v.map((x,i2)=>({ms:x,t:latsT[k][i2]})).filter(p2=>p2.t>=WARM_MS).map(p2=>+p2.ms.toFixed(2));
      if(warm.length)rec.raw[k+'_warm']=warm;
    }
    rec.sse.wanted=streams.length;
    console.log('SLICE_RESULT '+JSON.stringify(rec));
    process.exit(0);
  })().catch(e=>{console.error('SLICE_FAIL',e);process.exit(1);});
  return;
}
/* ── primary راننده ── */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function control(p){return new Promise((resolve,reject)=>{const q=require('http').get('http://127.0.0.1:9000'+p,r=>{let a=[];r.on('data',c=>a.push(c));r.on('end',()=>{try{const j=JSON.parse(Buffer.concat(a));r.statusCode===200?resolve(j):reject(Error(JSON.stringify(j)))}catch(e){reject(e)}})}).on('error',reject);});}
const results=[];
function save(){fs.writeFileSync(OUT+'/results2.json',JSON.stringify({method:'v5 distributed-driver + multi-process TLS relay; same product HTTP+SQLite school processes; no cloud services or production data',results},null,2));}
async function phase(n,profile,{secs=35,rtt=80,mbps=100}={}){
  await control('/start?n='+n);await control('/mode?rtt='+rtt+'&mbps='+mbps);await sleep(1000);
  const before=await control('/stats'),fixture=await control('/fixture');
  const base=profile.startsWith('staff')?fixture.staff:[...fixture.staff,...fixture.students,...fixture.parents];
  let fraction=profile==='all-100pct'?1:.2;
  /* معیار واقع‌گرایانه (تصمیم مالک ۲۰۲۶-۱۲-۰۷): کلاینتِ هم‌زمانِ «کل» ثابت —
     سهم هر مدرسه با تعداد مدارس کوچک می‌شود (مثلاً ۵۱۲ کل روی ۴ و ۸ مدرسه). */
  const want=+(process.env.CLIENTS_TOTAL||0);
  if(want)fraction=Math.min(1,want/(n*base.length));
  const cand=base.filter((_,i)=>i<45?profile.startsWith('staff')?i<Math.ceil(45*fraction):true:(i%5===0));
  let selected=cand.slice(0,Math.max(1,Math.round(fraction*base.length)));
  const users=[];for(let s=0;s<n;s++)for(let i=0;i<selected.length;i++)users.push({s,u:selected[i],since:new Date().toISOString(),cursorId:'',next:performance.now()+300000});
  const writerCount=n*(10000/15000);const writerEveryMs=Math.max(250,10000/writerCount)*W;
  const per=Math.ceil(users.length/W);
  const started=new Date().toISOString();const driverBefore=process.cpuUsage(),driverWall=performance.now();
  const workers=[];
  for(let p=0;p<W;p++){
    const slice={profile,n,secs,sliceStart:p*per,count:Math.min(per,users.length-p*per),canWrite:p===0,writerEveryMs};
    const c=cp.fork(__filename,[],{env:{...process.env,DRIVER_SLICE:JSON.stringify(slice),DRIVER_P:String(p)},silent:true});
    const out=[];c.stdout.on('data',d=>out.push(d));c.stderr.on('data',d=>process.stderr.write(d));
    c.p=Promise.race([new Promise(r=>c.on('exit',()=>r(Buffer.concat(out).toString()))),sleep((secs+90)*1000).then(()=>{c.kill('SIGKILL');return Buffer.concat(out).toString();})]);
    workers.push(c);
  }
  const outs=await Promise.all(workers.map(w=>w.p));
  const slices=outs.map(o=>{const i=o.indexOf('SLICE_RESULT ');return i<0?null:JSON.parse(o.slice(i+13));});
  if(slices.some(s=>!s))throw Error('driver worker failed');
  const after=await control('/stats');
  const rec={kind:'activity',n,profile,secs,rtt,mbps,driver_workers:W,relay_ports:PORTS,started,actual_ms:Math.max(...slices.map(s=>s.actual_ms)),statuses:{},errors:{},lat:{},sse:{wanted:0,opened:0,rejected:0,changes:0,disconnects:0},up:0,down:0,ops_applied:0,ops_expected:0,coalesced_reads:0,scheduled:0,dropped:0,max_inflight:0};
  for(const s of slices){for(const[k,v]of Object.entries(s.statuses))rec.statuses[k]=(rec.statuses[k]||0)+v;for(const[k,v]of Object.entries(s.errors))rec.errors[k]=(rec.errors[k]||0)+v;rec.sse.wanted+=s.sse.wanted;rec.sse.opened+=s.sse.opened;rec.sse.rejected+=s.sse.rejected;rec.sse.changes+=s.sse.changes;rec.sse.disconnects+=s.sse.disconnects;rec.up+=s.up;rec.down+=s.down;rec.ops_applied+=s.ops_applied;rec.ops_expected+=s.ops_expected;rec.coalesced_reads+=s.coalesced_reads;rec.scheduled+=s.scheduled;rec.dropped+=s.dropped;rec.max_inflight=Math.max(rec.max_inflight,s.max_inflight);}
  for(const name of ['delta_pull','push_batch']){const all=slices.flatMap(s=>s.raw[name]||[]);rec.lat[name]=summarize(all);
    const warm=slices.flatMap(s=>s.raw[name+'_warm']||[]);if(warm.length)rec.lat[name+'_warm']=summarize(warm);}
  rec.active_clients=slices.reduce((n2,s)=>n2+s.sse.wanted,0);rec.registered_users=n*1095;
  rec.server_cpu_cores=(after.cpu_ms-before.cpu_ms)/rec.actual_ms;rec.server_rss_max=Math.max(...slices.map(()=>0),before.rss,after.rss);rec.driver_cpu_cores=(process.cpuUsage(driverBefore).user)/1000/(performance.now()-driverWall);
  rec.cgroup_after=after.cgroup;rec.disk=await control('/disk');
  rec.slice_debug=slices.map(s=>({worker:s.worker,clients:s.clients,sse:s.sse,firstChunks:(s.raw&&s.raw.firstChunks)||[],errors:s.errors}));
  rec.success=Object.keys(rec.errors).length===0&&rec.dropped===0&&rec.ops_applied===rec.ops_expected&&rec.sse.opened===rec.sse.wanted&&(rec.lat.delta_pull?.p95??Infinity)<1000&&(rec.lat.push_batch?.p95??Infinity)<1000;
  results.push(rec);save();console.log(JSON.stringify(rec));
  await sleep(1500);return rec;
}
(async()=>{
  const ns=(process.env.PHASES||'4,8').split(',').map(Number),SECS=+(process.env.SECS||60);
  const summary={start:new Date().toISOString(),note:'redesigned harness per owner decision 2026-12-07: distributed driver ('+W+' workers) + '+PORTS.length+'-worker TLS relay; paced writes; 5-minute safety read'};
  for(const n of ns)await phase(n,'all-live',{secs:SECS,rtt:+(process.env.RTT||80),mbps:+(process.env.MBPS||100)});
  fs.writeFileSync(OUT+'/summary2.json',JSON.stringify(summary,null,2));
  await control('/start?n=0');
  console.log('HIGHCONC2_DONE');process.exit(0);
})().catch(e=>{fs.writeFileSync(OUT+'/summary2.json',JSON.stringify({error:e.stack},null,2));console.error(e);process.exit(1);});
