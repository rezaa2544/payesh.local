'use strict';
// Durable server-side delivery queue; not the device's offline queue.
// Stored in the same WAL/FULL transaction as the accepted operation.
const crypto=require('node:crypto');
const s3=require('./s3mem');
const MAX_JOBS=1024,MAX_BYTES=64*1024*1024;
const busy=new WeakSet(),timers=new WeakMap();
function destination(cfg){return crypto.createHash('sha256').update(JSON.stringify([cfg.endpoint,cfg.bucket,cfg.prefix||'payesh/'])).digest('hex');}
/* ردیف ۲۳۹-ج: وضعیت صف باید «مقصدِ گیرکرده» را صریح بگوید — payloadهای
   مقصد قدیمی سقف ۱۰۲۴/۶۴MiB را پر می‌کنند و بدون هشدار، backpressure
   نوشتن‌ها را می‌بندد. سیاست: هیچ حذف خاموشی نیست؛ با بازگشت پیکربندیِ
   قدیمی همان payloadها FIFO تحویل می‌شوند؛ هشدار در status و /api/health.
   stale=true فقط برای سطوح مشاهده (/api/health) — مسیر داغ enqueue با
   stale=false از تجمیع اضافه می‌گذرد (بازبینی مستقل ۲۳۹، ج۲). */
function status(store,{stale=true}={}){
  const r=store._p('SELECT COUNT(*) AS jobs,COALESCE(SUM(length(CAST(payload AS BLOB))),0) AS bytes FROM mirror_delivery').get();
  const out={jobs:Number(r.jobs),bytes:Number(r.bytes)};
  if(stale){
    const cfg=s3.saved(store);
    if(cfg&&cfg.enabled){
      const cur=destination(cfg);
      const s=store._p('SELECT COUNT(*) AS jobs,COALESCE(SUM(length(CAST(payload AS BLOB))),0) AS bytes FROM mirror_delivery WHERE destination<>?').get(cur);
      out.stale_jobs=Number(s.jobs);out.stale_bytes=Number(s.bytes);
      if(out.stale_jobs>0)out.destination_changed=true;
    }else{out.stale_jobs=0;out.stale_bytes=0;}
    out.capacity={jobs:out.jobs+'/'+MAX_JOBS,bytes:out.bytes+'/'+MAX_BYTES};
  }
  return out;
}
function enqueue(store,actor,accepted,ctx={}){
 if(ctx.outbox||!['manager','vice','teacher','staff'].includes(actor.role))return 0;
 const cfg=s3.saved(store);if(!cfg?.enabled)return 0;
 // Pair each ACK with the exact operation that committed. A different rejected
 // operation in the same batch can reuse its UID and must not be mirrored.
 const items=accepted.map(({op,ack})=>({uid:String(op.uid),op:{...op,id:ack.id,base_device:ctx.device_id}}));
 if(!items.length)return 0;
 if(!store._txDeferWrites)throw Error('mirror delivery must be queued inside the data transaction');
 const outbox=require('./outbox');
 // The sync HTTP endpoint accepts bodies up to 8 MiB. A committed operation
 // can legitimately include a 60k attachment, so the mobile outbox's 32 KiB
 // per-item default is too small here. Keep a hard limit and durable admission.
 const MAX_MIRROR_ITEM=16*1024*1024;
 const chunks=outbox.chunkItems(items,{maxItemBytes:MAX_MIRROR_ITEM,maxEnvelopeBytes:MAX_MIRROR_ITEM});
 if(chunks.reduce((n,c)=>n+c.length,0)!==items.length)throw Error('mirror_item_too_large');
 const rows=chunks.map(items=>({name:'durable-'+crypto.randomUUID()+'.json',payload:JSON.stringify(outbox.buildEnvelope(store,{user:actor.user,device:ctx.device_id||actor.device?.id||'server',items}))}));
 const st=status(store,{stale:false}),bytes=rows.reduce((n,r)=>n+Buffer.byteLength(r.payload),0);
 if(st.jobs+rows.length>MAX_JOBS||st.bytes+bytes>MAX_BYTES)throw Error('mirror_delivery_backpressure');
 for(const row of rows)store._p('INSERT INTO mirror_delivery(name,destination,payload) VALUES(?,?,?)').run(row.name,destination(cfg),row.payload);
 return rows.length;
}
async function flush(store,{put=s3.put,limit=8}={}){
 if(store.closed||busy.has(store))return {sent:0};busy.add(store);let sent=0;
 try{
  const cfg=s3.saved(store);if(!cfg?.enabled)return {sent:0};
  // Bounded page and serial PUTs: memory does not grow with the disk queue.
  for(let n=0;n<Math.min(8,Math.max(0,limit));n++){
   // Retain old-destination payloads without ever sending them to a new bucket;
   // they remain bounded and become deliverable if the old configuration returns.
   const row=store._p('SELECT name,destination,payload FROM mirror_delivery WHERE destination=? ORDER BY rowid LIMIT 1').get(destination(cfg));
   if(!row||row.name==null){const old=store._p('SELECT 1 AS pending FROM mirror_delivery LIMIT 1').get();return old&&old.pending!=null?{sent,blocked:'destination_changed'}:{sent};}
   await put(cfg,String(cfg.prefix||'payesh/')+'outbox/pending/'+row.name,row.payload);
   if(store.closed)break;
   store._p('DELETE FROM mirror_delivery WHERE name=?').run(row.name);sent++;
  }
  return {sent};
 }finally{busy.delete(store);}
}
function start(store){stop(store);const t=setInterval(()=>{flush(store).catch(()=>{});},5000);t.unref?.();timers.set(store,t);setImmediate(()=>{flush(store).catch(()=>{});});}
function stop(store){const t=timers.get(store);if(t)clearInterval(t);timers.delete(store);}
module.exports={enqueue,flush,start,stop,status,MAX_JOBS,MAX_BYTES};
