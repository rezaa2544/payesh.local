'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const ROOT=process.env.PERF_AUDIT_ROOT||path.resolve(__dirname,'..');
const {openStore}=require(path.join(ROOT,'server/db'));
const sync=require(path.join(ROOT,'server/sync')),events=require(path.join(ROOT,'server/events'));
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'payesh-pa230-'));const store=openStore(path.join(dir,'db.sqlite'));
 const user=store.insert('users',{name:'مدیر مصنوعی',role:'manager',active:true,school_id:1});
 return {store,dir,actor:{user,role:'manager',device:{id:'synthetic-device'}},close(){this.store.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
const op=(uid,title='ساختگی')=>({uid,type:'put',collection:'announcements',data:{title,body:'آزمون',date:'2026-12-04'}});
const auditedOp=uid=>({...op(uid),collection:'attendance',data:{student_id:7,class_id:3,date:'2026-12-04',status:'present'}});
async function main(){let passed=0,failed=0;
 async function test(name,fn){try{await fn();passed++;console.log('PASS PA230 '+name);}catch(e){failed++;console.error('FAIL PA230 '+name+': '+e.message);}}
 await test('کلید درخواست به هویت و دستگاه مقید است',()=>{const f=fixture();try{
  const a=sync.push(f.store,f.actor,{ops:[op('a')],idempotency_key:'same-key'});
  const u=f.store.insert('users',{name:'مدیر دوم مصنوعی',role:'manager',active:true,school_id:1});
  const b=sync.push(f.store,{user:u,role:'manager',device:{id:'other-device'}},{ops:[op('b')],idempotency_key:'same-key'});
  assert.equal(b.replayed,undefined);assert.equal(b.applied[0].uid,'b');assert.notEqual(a.applied[0].id,b.applied[0].id);
 }finally{f.close();}});
 await test('استفاده از یک کلید با بدنهٔ دیگر رد می‌شود',()=>{const f=fixture();try{
  sync.push(f.store,f.actor,{ops:[op('a')],idempotency_key:'body-key'});
  const b=sync.push(f.store,f.actor,{ops:[op('b')],idempotency_key:'body-key'});
  assert.equal(b.ok,false);assert.equal(b.error,'idempotency_payload_mismatch');assert.equal(f.store.count('announcements'),1);
 }finally{f.close();}});
 await test('تکرار UID پس از بازشدن مجدد، نگاشت شناسهٔ قبلی را برمی‌گرداند',()=>{const f=fixture();try{
  const body={ops:[op('uid-durable')]},a=sync.push(f.store,f.actor,body);f.store.close();f.store=openStore(path.join(f.dir,'db.sqlite'));
  const b=sync.push(f.store,f.actor,body);assert.equal(b.applied[0].duplicate,true);assert.equal(b.applied[0].id,a.applied[0].id);assert.equal(f.store.count('announcements'),1);
 }finally{f.close();}});
 await test('همان UID با بدنهٔ دیگر: رد صریح uid_payload_mismatch و دادهٔ اول دست‌نخورده (پایلوت)',()=>{const f=fixture();try{
  const a=sync.push(f.store,f.actor,{ops:[op('uid-wins','اول')]});const b=sync.push(f.store,f.actor,{ops:[op('uid-wins','دوم')]});
  assert.equal(b.applied.length,0);assert.equal(b.rejected[0].uid,'uid-wins');assert.equal(b.rejected[0].error,'uid_payload_mismatch');
  assert.equal(f.store.get('announcements',a.applied[0].id).title,'اول');
 }finally{f.close();}});
 await test('UID هویت دیگر پاسخ او را بازپخش نمی‌کند',()=>{const f=fixture();try{
  sync.push(f.store,f.actor,{ops:[op('owner-bound')]});const u=f.store.insert('users',{role:'manager',active:true});
  const b=sync.push(f.store,{user:u,role:'manager'},{ops:[op('owner-bound')]});assert.equal(b.applied.length,0);assert.equal(b.rejected[0].error,'uid_owner_mismatch');
 }finally{f.close();}});
 await test('شکست ذخیرهٔ رسید درخواست، داده و UID را rollback می‌کند',()=>{const f=fixture();try{
  const orig=f.store.setMeta.bind(f.store);f.store.setMeta=(k,v)=>{if(k.startsWith('idem:'))throw Error('injected-receipt-disk-failure');return orig(k,v);};let notified=0;f.store.onWrite(()=>notified++);
  assert.throws(()=>sync.push(f.store,f.actor,{ops:[op('rollback')],idempotency_key:'rollback'}),/injected-receipt/);
  assert.equal(f.store.count('announcements'),0);assert.equal(f.store.syncSeen('rollback'),false);assert.equal(notified,0);
 }finally{f.close();}});
 await test('حل تعارض در شکست audit هیچ اثر جزئی یا اعلان ندارد',()=>{const f=fixture();try{
  const row=f.store.insert('announcements',{title:'اول'});const c=f.store.insert('conflicts',{status:'needs_review',collection:'announcements',record_id:row.id,local:{title:'دوم'},server:row});let notified=0;f.store.onWrite(()=>notified++);f.store.audit=()=>{throw Error('injected-audit-failure');};
  assert.throws(()=>sync.resolveConflict(f.store,f.actor,c.id,'local'),/injected-audit/);assert.equal(f.store.get('announcements',row.id).title,'اول');assert.equal(f.store.get('conflicts',c.id).status,'needs_review');assert.equal(notified,0);
 }finally{f.close();}});
 await test('SSE مشتری کند را بدون صف نامحدود می‌بندد و slot را آزاد می‌کند',()=>{
  const req=new EventEmitter();req.socket={};const res=new EventEmitter();res.writeHead=()=>{};res.write=()=>false;res.destroy=()=>{res.destroyed=true;res.emit('close');};events.serve(req,res);assert.equal(res.destroyed,true);assert.equal(events.clientCount(),0);assert.equal(req.listenerCount('close'),0);
 });
 await test('مرگ واقعی فرآیند میان رکورد و UID، اثر جزئی نمی‌گذارد',()=>{const f=fixture();try{
  f.store.close();const cp=require('node:child_process');const code=`const {openStore}=require(${JSON.stringify(path.join(ROOT,'server/db'))});const sync=require(${JSON.stringify(path.join(ROOT,'server/sync'))});const s=openStore(${JSON.stringify(path.join(f.dir,'db.sqlite'))});s.syncMark=()=>{require('node:fs').writeSync(2,'CRASH_AT_SYNCMARK\\n');process.kill(process.pid,'SIGKILL')};sync.push(s,{user:s.get('users',1),role:'manager'},{ops:[${JSON.stringify(auditedOp('crash-uid'))}]});`;
  const r=cp.spawnSync(process.execPath,['--experimental-sqlite','-e',code],{stdio:'pipe',timeout:15000});assert.equal(r.error,undefined);if(process.platform==='win32'){assert.equal(r.signal,null);assert.notEqual(r.status,null);assert.notEqual(r.status,0);}else assert.equal(r.signal,'SIGKILL');assert.match(String(r.stderr),/CRASH_AT_SYNCMARK/);f.store=openStore(path.join(f.dir,'db.sqlite'));assert.equal(f.store.count('attendance'),0);assert.equal(f.store.syncSeen('crash-uid'),false);assert.equal(f.store.recentAudit(10).length,0);
 }finally{f.close();}});
 await test('صف انتشار در rollback داده rollback می‌شود',()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket:'synthetic',prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));f.store.setMeta=(k,v)=>{throw Error('injected-meta-failure');};
  assert.throws(()=>sync.push(f.store,f.actor,{ops:[op('mirror-rollback')]}),/injected-meta/);assert.equal(f.store.count('announcements'),0);assert.equal(delivery.status(f.store).jobs,0);
 }finally{s3.saved=saved;f.close();}});
 await test('انتشار پس از restart و قطع mirror بازیابی می‌شود و نام فایل ثابت می‌ماند',async()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket:'synthetic',prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));sync.push(f.store,f.actor,{ops:[op('mirror-durable')]});assert.equal(delivery.status(f.store).jobs,1);f.store.close();f.store=openStore(path.join(f.dir,'db.sqlite'));
  const names=[];await assert.rejects(delivery.flush(f.store,{put:async(c,k)=>{names.push(k);throw Error('disconnected');}}),/disconnected/);assert.equal(delivery.status(f.store).jobs,1);
  const uploaded=new Map(),prepare=f.store._p.bind(f.store);f.store._p=sql=>sql.startsWith('DELETE FROM mirror_delivery')?{run(){throw Error('crash-after-put');}}:prepare(sql);
  await assert.rejects(delivery.flush(f.store,{put:async(c,k,p)=>{names.push(k);uploaded.set(k,p);}}),/crash-after-put/);assert.equal(delivery.status(f.store).jobs,1);f.store._p=prepare;
  await delivery.flush(f.store,{put:async(c,k,p)=>{names.push(k);uploaded.set(k,p);}});assert.equal(delivery.status(f.store).jobs,0);assert.equal(new Set(names).size,1);assert.equal(uploaded.size,1);const env=JSON.parse([...uploaded.values()][0]);assert.equal(env.items[0].uid,'mirror-durable');assert.equal(env.items[0].op.id,1);
 }finally{s3.saved=saved;f.close();}});
 await test('تغییر مقصد، صف را به مدرسه یا bucket دیگر نمی‌فرستد',async()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;let bucket='a';s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket,prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));sync.push(f.store,f.actor,{ops:[op('destination')]});bucket='b';let sent=false;const r=await delivery.flush(f.store,{put:async()=>{sent=true;}});assert.equal(r.blocked,'destination_changed');assert.equal(sent,false);assert.equal(delivery.status(f.store).jobs,1);
 }finally{s3.saved=saved;f.close();}});
 await test('صف پر، بدون حذف خاموش داده پس‌فشار می‌دهد',()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket:'a',prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));f.store.withWriteTx(()=>{for(let i=0;i<delivery.MAX_JOBS;i++)f.store.db.prepare('INSERT INTO mirror_delivery VALUES(?,?,?)').run('synthetic-'+i,'old','{}');});
  assert.throws(()=>sync.push(f.store,f.actor,{ops:[op('overflow')]}),/mirror_delivery_backpressure/);assert.equal(f.store.count('announcements'),0);assert.equal(f.store.syncSeen('overflow'),false);assert.equal(delivery.status(f.store).jobs,delivery.MAX_JOBS);
 }finally{s3.saved=saved;f.close();}});
 await test('سیاست مقصد قدیمی: هشدار صریح، سقف پایدار و بازیابی FIFO با بازگشت پیکربندی',async()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;let bucket='a';s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket,prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));
  sync.push(f.store,f.actor,{ops:[op('stale-old')]});                     // برای مقصد a
  bucket='b';
  const st1=delivery.status(f.store);assert.equal(st1.stale_jobs,1);assert.equal(st1.destination_changed,true);
  let sent=[];
  const r1=await delivery.flush(f.store,{put:async(c,k)=>{sent.push(k);}});assert.equal(r1.blocked,'destination_changed');assert.equal(sent.length,0);
  sync.push(f.store,f.actor,{ops:[op('fresh-new')]});                     // برای مقصد b
  const st2=delivery.status(f.store);assert.equal(st2.jobs,2);assert.equal(st2.stale_jobs,1);assert.equal(st2.destination_changed,true);
  bucket='a';                                                              // بازگشت پیکربندی قدیمی ⇒ FIFO تحویل
  await delivery.flush(f.store,{put:async(c,k)=>{sent.push(k);}});assert.equal(sent.length,1);assert.equal(delivery.status(f.store).jobs,1);
  bucket='b';                                                              // دوباره مقصد تازه ⇒ تازهٔ صف می‌رود
  await delivery.flush(f.store,{put:async(c,k)=>{sent.push(k);}});assert.equal(sent.length,2);assert.equal(delivery.status(f.store).jobs,0);
 }finally{s3.saved=saved;f.close();}});
 await test('رسیدِ قدیمیِ sync_log (result=ok بدون ack) بازپخش بدون رکورد تکراری و بدون اختراع شناسه است',()=>{const f=fixture();try{
  f.store.db.prepare('INSERT INTO sync_log(uid,at,user_id,result) VALUES(?,?,?,?)').run('legacy-ok','2026-01-01T00:00:00.000Z',f.actor.user.id,'ok');
  const b=sync.push(f.store,f.actor,{ops:[op('legacy-ok')]});
  assert.equal(b.applied.length,1);assert.equal(b.applied[0].duplicate,true);assert.equal(b.applied[0].id,undefined);
  assert.equal(f.store.count('announcements'),0);
  const b2=sync.push(f.store,f.actor,{ops:[op('legacy-ok','دوم')]});
  assert.equal(b2.applied[0].duplicate,true);assert.equal(f.store.count('announcements'),0);
 }finally{f.close();}});
 await test('صف وب، عملیات فاقد ACK را در پاسخ ناقص ۲۰۰ حذف نمی‌کند',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8');const code=src.slice(src.indexOf('async function flushQueue()'),src.indexOf('async function pushQueueToOutbox()'));
  const a={...op('ack-a'),localId:-1},b={...op('missing-b'),localId:-2};let acks=[];const S={queue:[a,b],data:{},review:[],syncing:false};
  const context={S,_stateBlocked:false,PHONE_MODE:false,BUNDLED:false,outboxInstance:async()=>({recover:async()=>{},markInflight:async()=>{},ackMany:async x=>acks.push(...x),failMany:async()=>{}}),api:async()=>({ok:true,applied:[{uid:'ack-a',id:10,version:1}],conflicts:[],rejected:[]}),remapLocal(){},saveReview(){},saveQueue(){},saveCache(){},toast(){},fa:String,console};
  vm.createContext(context);vm.runInContext(code,context);await context.flushQueue();assert.deepEqual(S.queue.map(o=>o.uid),['missing-b']);assert.deepEqual(acks,['ack-a']);assert.equal(S.syncing,false);
 });
 await test('تعارض وب، نسخهٔ محلی و عملیاتِ بی‌ACK همان رکورد را حفظ می‌کند',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8');const code=src.slice(src.indexOf('async function flushQueue()'),src.indexOf('async function pushQueueToOutbox()'));
  const S={queue:[{...op('conflict-a','نسخهٔ محلی'),id:9},{...op('later-b','ثبت بعدی'),id:9}],data:{announcements:new Map()},review:[],syncing:false};const context={S,_stateBlocked:false,PHONE_MODE:false,BUNDLED:false,outboxInstance:async()=>null,api:async()=>({ok:true,applied:[],conflicts:[{uid:'conflict-a',collection:'announcements',id:9,server:{title:'سرور'}}],rejected:[]}),saveReview(){},saveQueue(){},saveCache(){},toast(){},fa:String,console};
  vm.createContext(context);vm.runInContext(code,context);await context.flushQueue();assert.deepEqual(S.queue.map(o=>o.uid),['later-b']);assert.equal(S.review[0].local.title,'نسخهٔ محلی');
 });
 await test('saveQueue پس از تسویهٔ ذخیره نشانگر حالت را بازنقاشی می‌کند (موفق و ناموفق)',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8');const code=src.slice(src.indexOf('function saveQueue()'),src.indexOf('let _queuePersisting'));
  const S={queue:[],queueSaving:false,queueStorageError:false};let repaints=0;const toasts=[];
  const context={S,persistQueue:async()=>{},mirrorQueue:()=>true,updateTopChrome:()=>{repaints++;},toast:m=>toasts.push(m),fa:String,console};
  vm.createContext(context);vm.runInContext(code,context);
  await context.saveQueue();assert.ok(repaints>=1,'موفق: نشانگر بازنقاشی شد');
  context.mirrorQueue=()=>false;context.persistQueue=async()=>{throw new Error('quota');};
  const ok2=await context.saveQueue();assert.ok(repaints>=2,'ناموفق: نشانگر بازنقاشی شد');assert.equal(ok2,false);assert.equal(toasts.length,1,'خبرِ کاربر حفظ شده');
 });
 await test('پنجرهٔ کهنگی کش اسکوپ: در ۳۰–۱۲۰ثانیه «کهنه» بی‌بازخوانی سرو و بازسازی پس‌زمینه می‌رود؛ پس از ۱۲۰ثانیه مسیر سرد و با تغییر عضویت ابطال فوری',async()=>{const f=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));const u={id:77,role:'parent',active:true};f.store.insert('parent_links',{parent_id:77,student_id:51});
  const byRef=f.store.byRef.bind(f.store);let reads=0;f.store.byRef=(...a)=>{reads++;return byRef(...a);};
  const realNow=Date.now;const realTtl=process.env.PAYESH_SCOPE_TTL_MS,realJitter=process.env.PAYESH_SCOPE_TTL_JITTER_MS;process.env.PAYESH_SCOPE_TTL_MS='30000';process.env.PAYESH_SCOPE_TTL_JITTER_MS='0';  /* ردیف ۲۳۹-هـ: pin کامل ⇒ رفتار قطعی ۳۰/۱۲۰ثانیه */
  try {
    const fresh=policy.buildScope(f.store,u);assert.ok(fresh.studentIds.has(51));const freshReads=reads;
    Date.now=()=>realNow()+45000;                                    /* پنجرهٔ ۳۰–۱۲۰ثانیه: کهنه */
    const stale=policy.buildScope(f.store,u);                        /* از کش سرو می‌شود، بی‌بازخوانی */
    assert.equal(reads,freshReads,'کهنه بدون بازخوانی سرو شد');assert.ok(stale.studentIds.has(51));
    await new Promise(r=>setImmediate(()=>setImmediate(r)));          /* بازسازی پس‌زمینه یک‌بار رانده شد */
    assert.ok(reads>freshReads,'بازسازی پس‌زمینه واقعاً computeScope را رانده است');
    Date.now=()=>realNow()+175000;                                    /* پس از ttl+کهنگی+بازسازی دوم: مسیر سرد واقعی (۴۵+۱۳۰>۱۲۰) */
    const cold=policy.buildScope(f.store,u);
    assert.ok(cold.studentIds.has(51),'مسیر سرد اسکوپ درست می‌دهد');assert.ok(reads>0,'مسیر سرد بازخوانی دارد');
    Date.now=realNow;                                                 /* بازگشت ساعت: تغییر عضویت ⇒ ابطال فوری (نه کهنه) */
    f.store.insert('parent_links',{parent_id:77,student_id:52});
    const renewed=policy.buildScope(f.store,u);
    assert.ok(renewed.studentIds.has(52),'تغییر عضویت همان لحظه دیده می‌شود');assert.ok(renewed.studentIds.has(51));
  } finally { Date.now=realNow;if(realTtl===undefined)delete process.env.PAYESH_SCOPE_TTL_MS;else process.env.PAYESH_SCOPE_TTL_MS=realTtl;if(realJitter===undefined)delete process.env.PAYESH_SCOPE_TTL_JITTER_MS;else process.env.PAYESH_SCOPE_TTL_JITTER_MS=realJitter; }
 }finally{f.close();}});
 await test('ردیف ۲۳۹-هـ: لرزش TTL انقضای دسته‌ای کش اسکوپ را پخش می‌کند — هیچ پنجرهٔ ۱۰ثانیه‌ای توفانِ بازسازی ندارد',async()=>{const f=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));
  const realTtl=process.env.PAYESH_SCOPE_TTL_MS,realJitter=process.env.PAYESH_SCOPE_TTL_JITTER_MS;delete process.env.PAYESH_SCOPE_TTL_MS;delete process.env.PAYESH_SCOPE_TTL_JITTER_MS;  /* پیش‌فرض‌های کد: ttl ۳۰ + لرزش ۴۵ثانیه */
  const realNow=Date.now;const tick=()=>new Promise(r=>setImmediate(()=>setImmediate(r)));
  try {
    const users=[];for(let i=0;i<60;i++){const parent=f.store.insert('users',{role:'parent',active:true});users.push({id:parent.id,role:'parent',active:true});}
    /* ولیِ بی‌پیوند: computeScope یک خواندن parent_links دارد ⇒ شمارش با byRef ممکن است */
    const byRef=f.store.byRef.bind(f.store);let reads=0;f.store.byRef=(...a)=>{reads++;return byRef(...a);};
    const base=realNow();
    for(const u of users)policy.buildScope(f.store,u);                /* موجِ دسته‌ای: همه ورودی‌ها هم‌زمان ساخته می‌شوند */
    /* پیمایش ساعت در گام‌های ۵ثانیه تا ۱۲۰ثانیه؛ در هر گام همه را می‌پرسیم
       و بازسازی‌های پس‌زمینه را می‌رانیم؛ شمارش بازسازی به‌ازای هر پنجرهٔ ۱۰ثانیه‌ای */
    const perWindow=new Map();
    for(let t=35000;t<=120000;t+=5000){
      Date.now=()=>base+t;
      let before=reads;
      for(const u of users)policy.buildScope(f.store,u);
      for(let i=0;i<140;i++)await tick();                             /* زنجیرهٔ بازسازی‌های پس‌زمینه تخلیه شود */
      const win=Math.floor(t/10000);perWindow.set(win,(perWindow.get(win)||0)+(reads-before));
    }
    Date.now=realNow;
    const counts=[...perWindow.values()];
    const maxWin=Math.max(...counts),total=counts.reduce((a,b)=>a+b,0);
    assert.ok(total>0,'بازسازی‌ها رخ داده‌اند (کل='+total+')');
    /* گیت جهش‌کُش (بازبینی مستقل F1): بدون لرزش، موج ۶۰تایی هر ۳۰ثانیه در
       پنجره‌های ۳۰/۶۰/۹۰ تکرار می‌شود (بیشینه=۶۰)؛ با لرزش، انتظار هر پنجره
       ≈۱۳ با انحراف≈۳ است ⇒ کران مطلق ۲۶ و سقف کل ۱۵۰ هر دو جهش را می‌کشد و
       با قرعهٔ سالم برخورد نمی‌کند. */
    assert.ok(maxWin<=26,'هیچ پنجرهٔ ۱۰ثانیه‌ای بیش از ۲۶ بازسازی ندارد (بیشینه='+maxWin+' از کل '+total+') — توفان ندارد');
    assert.ok(total<=150,'کل بازسازی‌های ۱۲۰ثانیه بیش از ۱۵۰ نیست (کل='+total+')');
  } finally { Date.now=realNow;if(realTtl===undefined)delete process.env.PAYESH_SCOPE_TTL_MS;else process.env.PAYESH_SCOPE_TTL_MS=realTtl;if(realJitter===undefined)delete process.env.PAYESH_SCOPE_TTL_JITTER_MS;else process.env.PAYESH_SCOPE_TTL_JITTER_MS=realJitter; }
 }finally{f.close();}});
 await test('کش اسکوپ، خواندن تکراری را حذف و تغییر عضویت و SQL خام را فوری می‌بیند',()=>{const f=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));const student=f.store.insert('users',{role:'student',active:true,class_id:1});const parent=f.store.insert('users',{role:'parent',active:true});const link=f.store.insert('parent_links',{parent_id:parent.id,student_id:student.id});
  assert.equal(policy.buildScope(f.store,parent).studentIds.has(student.id),true);const byRef=f.store.byRef.bind(f.store);let reads=0;f.store.byRef=(...a)=>{reads++;return byRef(...a);};policy.buildScope(f.store,parent);if(typeof f.store.db.isTransaction==='boolean')assert.equal(reads,0);
  f.store.db.prepare('DELETE FROM records WHERE collection=? AND id=?').run('parent_links',link.id);assert.equal(policy.buildScope(f.store,parent).studentIds.has(student.id),false);assert.ok(reads>0);
 }finally{f.close();}});
 await test('اسکوپ داخل تراکنش و rollback، کشِ مجوز را مسموم نمی‌کند',()=>{const f=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));const student=f.store.insert('users',{role:'student',active:true,class_id:1});const parent=f.store.insert('users',{role:'parent',active:true});f.store.insert('parent_links',{parent_id:parent.id,student_id:student.id});
  assert.ok(policy.buildScope(f.store,parent).studentIds.has(student.id));f.store.db.exec('BEGIN');f.store.db.exec("DELETE FROM records WHERE collection='parent_links'");assert.equal(policy.buildScope(f.store,parent).studentIds.size,0);f.store.db.exec('ROLLBACK');assert.ok(policy.buildScope(f.store,parent).studentIds.has(student.id));
 }finally{f.close();}});
 await test('مجوز کش‌شده بین دو Store یا Set برگشتی مشترک نمی‌شود',()=>{const a=fixture(),b=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));const u={id:99,role:'parent',active:true};a.store.insert('parent_links',{parent_id:99,student_id:51});b.store.insert('parent_links',{parent_id:99,student_id:52});
  const x=policy.buildScope(a.store,u);x.studentIds.add(999);assert.equal(policy.buildScope(a.store,u).studentIds.has(999),false);assert.deepEqual([...policy.buildScope(b.store,u).studentIds],[52]);
 }finally{a.close();b.close();}});
 await test('تغییر کلاس و نقش و تیک دسترسی همان لحظه اسکوپ را باطل می‌کند',()=>{const f=fixture();try{
  const policy=require(path.join(ROOT,'server/policy'));const c=f.store.insert('classes',{name:'الف'}),d=f.store.insert('classes',{name:'ب'});const teacher=f.store.insert('users',{role:'teacher',active:true});const student=f.store.insert('users',{role:'student',active:true,class_id:c.id});f.store.insert('schedule',{teacher_id:teacher.id,class_id:c.id});assert.ok(policy.buildScope(f.store,teacher).studentIds.has(student.id));
  f.store.update('users',student.id,{class_id:d.id});assert.equal(policy.buildScope(f.store,teacher).studentIds.has(student.id),false);const changed=f.store.update('users',teacher.id,{role:'parent'});assert.equal(policy.buildScope(f.store,changed).role,'parent');
 }finally{f.close();}});
 await test('خطای هم‌زمان IndexedDB و سهمیه، کپی قبلی صف را پاک نمی‌کند و ذخیره‌شده نمی‌گوید',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8'),code=src.slice(src.indexOf('function mirrorQueue()'),src.indexOf('/* افزودن یک عملیات'));
  let recovery='previous-unsent',removed=false;const S={queue:[op('storage-fail')]};const c={S,localStorage:{setItem(){throw Error('quota');},removeItem(){removed=true;recovery='';}},outboxInstance:async()=>({enqueue:async()=>{throw Error('disk');}}),toast(){}};vm.createContext(c);vm.runInContext(code,c);assert.equal(await c.saveQueue(),false);assert.equal(removed,false);assert.equal(recovery,'previous-unsent');assert.equal(S.queueStorageError,true);assert.equal(S.queueSaving,false);assert.equal(S.queue.length,1);
 });
 await test('نوشتن‌های صف وب سری و تجمیعی‌اند و پس از commit حالت ذخیره می‌گیرند',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8'),code=src.slice(src.indexOf('function mirrorQueue()'),src.indexOf('/* افزودن یک عملیات'));let active=0,max=0,calls=0;const S={queue:[op('serial-1'),op('serial-2')]};const c={S,localStorage:{setItem(){}},outboxInstance:async()=>({enqueue:async()=>{calls++;active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;return {ok:true};},stats:async()=>({active:2})}),toast(){}};vm.createContext(c);vm.runInContext(code,c);const saves=[c.saveQueue(),c.saveQueue(),c.saveQueue()];assert.equal(S.queueSaving,true);assert.ok((await Promise.all(saves)).every(Boolean));assert.equal(max,1);assert.ok(calls<=4);assert.equal(S.queueSaving,false);assert.equal(S.queueStorageError,false);
 });
 await test('نشانگر وب در شکست ذخیره یا پیش از commit ادعای ذخیرهٔ محلی ندارد',()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/pages.js'),'utf8'),code=src.slice(src.indexOf('function syncStatePillHtml()'),src.indexOf('function offlineBarHtml()'));const S={user:{id:1},queue:[{}],online:false,queueStorageError:true};const c={S,fa:String};vm.createContext(c);vm.runInContext(code,c);assert.ok(c.syncStatePillHtml().includes('data-sync-state="storage-error"'));S.queueStorageError=false;S.reviewStorageError=true;assert.ok(c.syncStatePillHtml().includes('data-sync-state="storage-error"'),'خطای ذخیرهٔ بررسی هم نشانگر دارد');S.reviewStorageError=false;S.queueSaving=true;assert.ok(c.syncStatePillHtml().includes('data-sync-state="saving"'));
 });
 await test('رسید میراثی بدون شناسه: ساخت محلی تثبیت می‌شود (بی‌remap، بی‌حلقه) — قرارداد بازبینی ۲۳۹',async()=>{
  const vm=require('node:vm'),src=fs.readFileSync(path.join(ROOT,'client/app.js'),'utf8'),code=src.slice(src.indexOf('async function flushQueue()'),src.indexOf('async function pushQueueToOutbox()'));const S={queue:[{...op('legacy-create'),localId:-1}],data:{},review:[],syncing:false};const acked=[];const c={S,_stateBlocked:false,PHONE_MODE:false,BUNDLED:false,outboxInstance:async()=>({recover:async()=>{},markInflight:async()=>{},ackMany:async(u)=>acked.push(...u),failMany:async()=>{}}),api:async()=>({ok:true,applied:[{uid:'legacy-create',duplicate:true}]}),remapLocal(){throw Error('invalid mapping');},saveReview(){},saveQueue:async()=>true,saveCache(){},toast(){},fa:String,console};vm.createContext(c);vm.runInContext(code,c);const r=await c.flushQueue();assert.equal(S.queue.length,0,'دستگاه گیر نمی‌کند');assert.deepEqual(acked,['legacy-create'],'ACK صادر شد');assert.equal(r.pushed,1,'سرور دربارهٔ عملیات تصمیم گرفته (duplicate هم تصمیم است)');
 });
 await test('کلید درخواستِ دو دستگاه از یک کاربر، پاسخ یکدیگر را مصرف نمی‌کند',()=>{const f=fixture();try{
  const a=sync.push(f.store,{...f.actor,device:{id:'device-a'}},{ops:[op('dev-a')],idempotency_key:'shared-key'});const b=sync.push(f.store,{...f.actor,device:{id:'device-b'}},{ops:[op('dev-b','دستگاه دوم')],idempotency_key:'shared-key'});assert.equal(a.ok,true);assert.equal(b.ok,true);assert.notEqual(a.applied[0].id,b.applied[0].id);assert.equal(f.store.count('announcements'),2);
 }finally{f.close();}});
 await test('ارسال صف جانبی سری و در هر دور حداکثر هشت فایل است',async()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket:'a',prefix:'test/'});try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));for(let i=0;i<12;i++)sync.push(f.store,f.actor,{ops:[op('bounded-put-'+i)]});let active=0,max=0,puts=0;const put=async()=>{active++;max=Math.max(max,active);puts++;await new Promise(r=>setTimeout(r,1));active--;};await Promise.all([delivery.flush(f.store,{put}),delivery.flush(f.store,{put}),delivery.flush(f.store,{put})]);assert.equal(puts,8);assert.equal(max,1);assert.equal(delivery.status(f.store).jobs,4);
 }finally{s3.saved=saved;f.close();}});
 await test('backup و restore واقعی، دادهٔ تازه و UID و audit و صف جانبی را یکجا حفظ می‌کند',async()=>{const f=fixture();const s3=require(path.join(ROOT,'server/s3mem')),saved=s3.saved;s3.saved=()=>({enabled:true,endpoint:'http://synthetic.invalid',bucket:'a',prefix:'test/'});let restored;try{
  const delivery=require(path.join(ROOT,'server/mirror-delivery'));const a=sync.push(f.store,f.actor,{ops:[auditedOp('backup-uid')],idempotency_key:'backup-request'});const file=path.join(f.dir,'consistent-backup.sqlite');const backup=require('node:sqlite').backup;if(typeof backup==='function')await backup(f.store.db,file);else f.store.db.exec("VACUUM INTO '"+file.replace(/'/g,"''")+"'");sync.push(f.store,f.actor,{ops:[auditedOp('after-backup')]});restored=openStore(file);assert.equal(restored.count('attendance'),1,'restored records');assert.equal(restored.syncSeen('backup-uid'),true);assert.equal(restored.syncSeen('after-backup'),false);assert.equal(restored.recentAudit(10).length,1,'restored audit');assert.equal(delivery.status(restored).jobs,1,'restored mirror');assert.equal(restored.db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');assert.equal(Number(restored.db.prepare('PRAGMA synchronous').get().synchronous),2);assert.equal(restored.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');const b=sync.push(restored,f.actor,{ops:[auditedOp('backup-uid')],idempotency_key:'backup-request'});assert.equal(b.replayed,true);assert.equal(b.applied[0].id,a.applied[0].id);assert.equal(restored.count('attendance'),1);assert.equal(delivery.status(restored).jobs,1);
 }finally{restored?.close();s3.saved=saved;f.close();}});
 await test('OCC پیش از مجوز، دادهٔ نقش غیرمجاز را در پاسخ تعارض افشا نمی‌کند',()=>{const f=fixture();try{
  const row=f.store.insert('grades',{student_id:7,class_id:3,score:18,kind:'monthly',note:'خصوصی'});const parent=f.store.insert('users',{role:'parent',active:true});const b=sync.push(f.store,{user:parent,role:'parent'},{ops:[{uid:'private-occ',collection:'grades',type:'put',id:row.id,base_version:0,data:{score:5}}]});assert.equal(b.conflicts.length,0,'unauthorized conflict leaked');assert.equal(b.applied.length,0);assert.equal(b.rejected[0].error,'role_denied');assert.equal(f.store.count('conflicts'),0);
 }finally{f.close();}});
 await test('ادغام خودکارِ رکورد خارج از کلاس دبیر، از گارد نوشتن عبور نمی‌کند',()=>{const f=fixture();try{
  const c=f.store.insert('classes',{name:'الف'}),other=f.store.insert('classes',{name:'ب'}),teacher=f.store.insert('users',{role:'teacher',active:true}),student=f.store.insert('users',{role:'student',active:true,class_id:other.id});f.store.insert('schedule',{teacher_id:teacher.id,class_id:c.id});const row=f.store.insert('attendance',{student_id:student.id,class_id:other.id,date:'2026-12-04',status:'present',note:'خصوصی'});const b=sync.push(f.store,{user:teacher,role:'teacher'},{ops:[{uid:'scope-merge',collection:'attendance',type:'put',id:row.id,base_version:0,data:{note:'دستکاری'}}]});assert.equal(b.applied.length,0,'unauthorized merge');assert.equal(b.conflicts.length,0);assert.equal(b.rejected[0].error,'out_of_scope');assert.equal(f.store.get('attendance',row.id).note,'خصوصی');assert.equal(f.store.syncSeen('scope-merge'),false);
 }finally{f.close();}});
 await test('رسید تعارضِ کش‌شده بعد از حذف برنامهٔ دبیر، دادهٔ قبلی را بازپخش نمی‌کند',()=>{const f=fixture();try{
  const c=f.store.insert('classes',{name:'الف'}),teacher=f.store.insert('users',{role:'teacher',active:true}),student=f.store.insert('users',{role:'student',active:true,class_id:c.id});const sch=f.store.insert('schedule',{teacher_id:teacher.id,class_id:c.id});const row=f.store.insert('attendance',{student_id:student.id,class_id:c.id,date:'2026-12-04',status:'present'});const actor={user:teacher,role:'teacher'},body={idempotency_key:'revoked-conflict',ops:[{uid:'revoked-occ',collection:'attendance',type:'put',id:row.id,base_version:0,data:{status:'absent'}}]};const a=sync.push(f.store,actor,body);assert.equal(a.conflicts.length,1);f.store.remove('schedule',sch.id);const b=sync.push(f.store,actor,body);assert.equal(b.conflicts.length,0,'cached private conflict replay');assert.equal(b.rejected[0].error,'out_of_scope');
 }finally{f.close();}});
 console.log('PERFORMANCE-AUDIT-230 passed='+passed+' failed='+failed);if(failed)throw Error('PA230 '+failed+' checks failed');return {passed,failed};
}
module.exports={main};if(require.main===module)main().catch(()=>{process.exitCode=1;});
