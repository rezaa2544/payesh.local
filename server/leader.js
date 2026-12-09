'use strict';
/* ═══════════════════════════════════════════════════════════════════
   پایلوت — قفل اجاره‌ای نویسندهٔ صندوقچه (single-writer fencing)

   P0-5 (دستور مالک ۲۰۲۶-۱۲-۰۸): GET + PUT بی‌شرط + read-back «قفل
   توزیع‌شدهٔ امن» نیست — دو متقاضی که هر دو «نبود» را خوانده باشند
   هر دو می‌توانستند برنده شوند. حالا:
     ۱) پروبِ توانایی: اولین acquire برای هر صندوقچه، نوشتنِ شرطی را
        واقعاً می‌آزماید (دوبار create-if-absent روی کلید پُرب؛ دومین
        باید 412 بدهد). نتیجه کش می‌شود.
     ۲) store با CAS: گرفتن = create-if-absent (If-None-Match: *) و
        تازه‌سازی/قلب‌تپش = If-Match با ETagِ خوانده‌شده — fencing واقعی:
        نویسندهٔ رقیب با 412 رد می‌شود، هرگز آخرین‌نویسنده-برنده نیست.
     ۳) store بدون CAS: پیش‌فرض fail-closed — acquire با
        reason='fencing_unavailable' رد می‌شود و drain/publish «هیچ»
        نمی‌نویسند. تنها با مجوزِ صریح عملیاتی (cfg.allow_unfenced=true
        یا PAYESH_ALLOW_UNFENCED_LEASE=1 — یعنی «فقط یک سرور می‌نویسد و
        این را عملیاتی تضمین می‌کنم») اجارهٔ بی‌fence با نشان
        unfenced=true (در نتیجه و داخل خود leader.json: fenced=false)
        داده می‌شود. بازگشت ناامنِ پنهان ممنوع.
   ادعای «تک‌نویسندگی تضمین‌شده» فقط در حالت (۲) معنا دارد؛ در حالت (۳)
   محدودیت عملیاتی است نه تضمین فنی — گزارش باید همین را بگوید.

   کلیدها: outbox/leader.json  ← {v, server_id, acquired_at, heartbeat_at, ttl_ms, fenced}
           outbox/leader-probe.txt ← کلید موقتِ پروب (بعد از آزمون حذف)
   ═══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const s3mem = require('./s3mem');

const LEADER_PATH = 'outbox/leader.json';
const PROBE_PATH = 'outbox/leader-probe.txt';
const LEASE_MS = 10 * 60_000;

function keyOf(cfg, rel) {
  const p = String(cfg && cfg.prefix || '');
  return (p.endsWith('/') ? p : p ? p + '/' : '') + rel;
}

/* کشِ پروب توانایی نوشتنِ شرطی، به ازای هر صندوقچه — single-flight:
   دو drain هم‌زمان هرگز پروبِ موازی نمی‌سازند (پروبِ موازی خودش مسابقه
   می‌سازد و نتیجهٔ نادرست «بدون CAS» می‌دهد). */
const capCache = new Map();
const capPending = new Map();
/* prefix هم بخشی از هویت صندوقچه است (بازبینی مستقل — نود ۱۱): دو cfg با
   endpoint/bucket یکی و prefix متفاوت نباید کشِ توانایی مشترک بگیرند. */
function capKeyOf(cfg) { return String(cfg && cfg.endpoint || '') + '|' + String(cfg && cfg.bucket || '') + '|' + String(cfg && cfg.prefix || ''); }
let capGeneration = 0;

/* P0-A (دستور نهایی مالک) — پروبِ میان‌فرایندی امن:
   • کلید پروب برای «هر تلاش» یکتاست (پسوند تصادفی) — دو فرایندِ هم‌زمان
     هرگز روی یک کلید پروب مسابقه نمی‌سازند و 412 یکدیگر را «بدون CAS»
     تفسیر نمی‌کند.
   • فقط نتیجهٔ «قطعی» کش می‌شود: 412 روی دوبارِ‌ساختن = CAS دارد؛
     نادیده‌گرفتن شرط (دومین ساخت موفق) = CAS ندارد. هر شکست موقت
     (شبکه/۵xx/۴۰۳/timeout) «نامعلوم» است — false برمی‌گردد ولی کش
     نمی‌شود تا دور بعد دوباره آزموده شود؛ شکستِ گذرا هرگز «پشتیبانی
     نکردن دائمی» تفسیر نمی‌شود.
   • نسل (generation): پروبِ در پرواز پس از resetCapabilityCache دیگر
     نتیجه‌اش را در کش نمی‌نویسد (نود ۱۱ بازبینی مستقل — فلوک آزمونی). */
function supportsConditionalWrites(cfg) {
  const k = capKeyOf(cfg);
  if (capCache.has(k)) return Promise.resolve(capCache.get(k));
  if (capPending.has(k)) return capPending.get(k);
  const gen = capGeneration;
  const p = (async () => {
    const key = keyOf(cfg, PROBE_PATH.replace(/\.txt$/, '-' + crypto.randomBytes(4).toString('hex') + '.txt'));
    try {
      await s3mem.put(cfg, key, 'probe', { ifNoneMatch: '*' });      /* ساخت اول */
      let verdict;
      try { await s3mem.put(cfg, key, 'probe-2', { ifNoneMatch: '*' }); verdict = false; } /* شرط نادیده گرفته شد ⇒ قطعیِ بی‌CAS */
      catch (e) { if (e && e.status === 412) verdict = true; else throw e; }               /* 412 ⇒ قطعیِ CAS‌دار؛ بقیه = نامعلوم */
      if (gen === capGeneration) capCache.set(k, verdict);
      return verdict;
    } catch (e) {
      return false; /* نامعلوم — عمداً کش نمی‌شود */
    } finally {
      try { await s3mem.remove(cfg, key); } catch (e) { /* cleanup شکست خورد ⇒ نتیجه را تغییر نمی‌دهد */ }
    }
  })();
  capPending.set(k, p);
  p.finally(() => capPending.delete(k)).catch(() => {});
  return p;
}
/* فقط برای آزمون — کشِ پروب را خالی می‌کند (پروبِ در پرواز هم رها می‌شود) */
function resetCapabilityCache() { capGeneration++; capCache.clear(); capPending.clear(); }

function serverIdOf(store) {
  /* شناسهٔ پایدار این نصب — در meta؛ اگر نبود ساخته و ماندگار می‌شود. */
  const K = 'server:instance_id';
  let id = null;
  try { id = store.getMeta(K, null); } catch (e) { /* نو */ }
  if (typeof id === 'string' && /^[0-9a-f]{16}$/.test(id)) return id;
  id = crypto.randomBytes(8).toString('hex');
  try { store.setMeta(K, id); } catch (e) { /* */ }
  return id;
}

function freshLeader(doc, nowMs) {
  if (!doc || doc.v !== 1) return false;
  const hb = Number(doc.heartbeat_at || 0);
  const ttl = Number(doc.ttl_ms || 0);
  return hb > 0 && ttl > 0 && nowMs - hb < ttl;
}

async function readLeader(cfg) {
  try {
    const meta = typeof s3mem.getWithMeta === 'function' ? await s3mem.getWithMeta(cfg, keyOf(cfg, LEADER_PATH)) : { text: await s3mem.get(cfg, keyOf(cfg, LEADER_PATH)), etag: null };
    let doc = null;
    try { doc = JSON.parse(meta.text); } catch (e) { return { err: 'leader_verify_failed' }; }
    return { doc, etag: meta.etag || null };
  } catch (e) {
    if (e && e.status === 404) return { doc: null, etag: null };
    return { err: 'leader_read_failed' };
  }
}

async function acquire(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  const cas = await supportsConditionalWrites(cfg);
  const unfencedAllowed = (cfg && cfg.allow_unfenced === true) || process.env.PAYESH_ALLOW_UNFENCED_LEASE === '1';
  const r = await readLeader(cfg);
  if (r.err) return { ok: false, reason: r.err };
  const doc = r.doc;

  if (doc && freshLeader(doc, nowMs)) {
    if (doc.server_id !== me) {
      return { ok: false, reason: 'lease_held', holder: String(doc.server_id || ''), heartbeat_at: doc.heartbeat_at };
    }
    if (nowMs - Number(doc.heartbeat_at || 0) < LEASE_MS / 2) {
      /* P0-A (دستور مالک — بازبینی نهایی): reuse هم «گرفتن اجاره» است و
         همان پیش‌شرط‌ها را دارد — بدون CAS و بدون مجوز صریح، حتی اجارهٔ
         تازهٔ خودِ سرور پذیرفته نمی‌شود. سندی که `fenced:true` صریح
         ندارد هرگز «fenced» فرض نمی‌شود:
           • cas + fenced:true صریح ⇒ reuse با fenced.
           • cas + بدون نشان/نشان=false ⇒ از مسیر takeover شرطی ارتقا
             می‌یابد (If-Match) تا سند با fenced:true بازنویسی شود — نه
             reuse بی‌تحقیق.
           • بدون CAS ⇒ فقط با مجوز صریح و همیشه با unfenced:true صادق. */
      if (cas && doc.fenced === true) return { ok: true, leader: doc, reused: true, unfenced: false };
      if (!cas && unfencedAllowed) return { ok: true, leader: doc, reused: true, unfenced: true };
      /* cas بدون نشان درست یا بدون cas و بدون مجوز ⇒ به مسیر نوشتنِ شرطی
         می‌افتیم (که همان‌جا fail-closed یا ارتقای نشان می‌شود) */
    }
  }

  const next = {
    v: 1,
    server_id: me,
    acquired_at: doc && doc.server_id === me ? Number(doc.acquired_at || nowMs) : nowMs,
    heartbeat_at: nowMs,
    ttl_ms: LEASE_MS,
    fenced: cas,
  };
  if (!cas) {
    /* بدون CAS هیچ «اجارهٔ امن» ادعا نمی‌شود — پیش‌فرض بسته */
    if (!unfencedAllowed) return { ok: false, reason: 'fencing_unavailable' };
  }
  /* نوشتن شرطی: گرفتن/بازگرفتنِ اجاره = If-Match با ETagِ همین خواندن
     (و اگر شیء نبود، If-None-Match)؛ نویسندهٔ رقیب 412 می‌گیرد.
     P0-5 گارد: در مسیر CAS، وجودِ ETag پیش‌شرط «اجارهٔ fenced» است —
     GET بی‌ETag (پاسخ کاملِ سروری که شرط را رعایت نکرده) ⇒ fail-closed؛
     نوشتن بی‌شرط با ادعای fence، پنجرهٔ دو-رهبر می‌سازد. */
  /* نوشتن شرطی: گرفتن/بازگرفتنِ اجاره = If-Match با ETagِ همین خواندن
     (و اگر شیء نبود، If-None-Match)؛ نویسندهٔ رقیب 412 می‌گیرد.
     P0-5 گارد: در مسیر CAS، وجودِ ETag پیش‌شرط «اجارهٔ fenced» است —
     GET بی‌ETag (پاسخ کاملِ سروری که شرط را رعایت نکرده) ⇒ fail-closed؛
     نوشتن بی‌شرط با ادعای fence، پنجرهٔ دو-رهبر می‌سازد.
     بازبینی مستقل (P2-7): در مسیرِ بی‌CAS با مجوز، اگر ETag از خواندن
     در دسترس است، شرط بی‌هزینه پاس داده می‌شود — پروبِ قضاوت‌شده به
     خطا («بی‌CAS») نباید اجازهٔ رونویسیِ اجارهٔ If-Matchِ رقیبِ CAS‌دار
     را بدهد؛ storeهای بی‌شرطِ واقعی هم شرط را نادیده می‌گیرند (رفتار
     پیشین حفظ می‌شود). */
  if (cas && doc && !r.etag) return { ok: false, reason: 'leader_etag_unavailable' };
  const cond = doc ? { ifMatch: r.etag } : { ifNoneMatch: '*' };
  if (!cas) Object.assign(next, { fenced: false });
  let putRes = null;
  try { putRes = await s3mem.put(cfg, key, JSON.stringify(next), cond); }
  catch (e) {
    if (e && e.status === 412) return { ok: false, reason: 'lease_contended' };
    return { ok: false, reason: 'leader_write_failed' };
  }
  /* بازخوانی: نوشتنِ واقعی اثبات می‌شود؛ با CAS هم ETagِ پاسخ گواه است */
  if (cas && putRes && putRes.etag) {
    const back = await readLeader(cfg);
    if (back.err || !back.doc || back.doc.server_id !== me || back.doc.heartbeat_at !== next.heartbeat_at) {
      return { ok: false, reason: 'lease_contended' };
    }
    return { ok: true, leader: next, etag: putRes.etag, unfenced: false };
  }
  if (!cas) {
    const back = await readLeader(cfg);
    if (back.err || !back.doc || back.doc.server_id !== me) return { ok: false, reason: 'lease_contended' };
    return { ok: true, leader: next, unfenced: true };
  }
  const back2 = await readLeader(cfg);
  if (back2.err || !back2.doc || back2.doc.server_id !== me) return { ok: false, reason: 'lease_contended' };
  return { ok: true, leader: next, unfenced: false };
}

async function heartbeat(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  const cas = await supportsConditionalWrites(cfg);
  /* P0-A: تمدید هم «نوشتن» است — بدون CAS و بدون مجوز صریح ممنوع */
  const unfencedAllowed = (cfg && cfg.allow_unfenced === true) || process.env.PAYESH_ALLOW_UNFENCED_LEASE === '1';
  if (!cas && !unfencedAllowed) return { ok: false, reason: 'fencing_unavailable' };
  const r = await readLeader(cfg);
  if (r.err) return { ok: false, reason: 'leader_lost' };
  const doc = r.doc;
  if (!doc || doc.server_id !== me) return { ok: false, reason: 'lease_taken' };
  if (!freshLeader(doc, nowMs)) return { ok: false, reason: 'lease_expired' };
  /* P0-5 گارد: در مسیر CAS، تازگی بدون ETag = نوشتن بی‌شرط با ادعای fence — fail-closed */
  if (cas && !r.etag) return { ok: false, reason: 'leader_etag_unavailable' };
  doc.heartbeat_at = nowMs;
  doc.ttl_ms = LEASE_MS;
  /* P0-A: سند بی‌نشان `fenced` در مسیر CAS به fenced ارتقا می‌یابد؛
     در مسیر بی‌CAS صادقانه unfenced می‌ماند */
  doc.fenced = cas;
  try {
    /* بازبینی مستقل (P2-7): ETag موجود ⇒ همیشه شرط پاس می‌شود (حتی وقتی
       پروب به خطا «بی‌CAS» قضاوت کرده) — رونویسیِ اجارهٔ رقیب بسته می‌شود. */
    await s3mem.put(cfg, key, JSON.stringify(doc), r.etag ? { ifMatch: r.etag } : {});
  } catch (e) {
    if (e && e.status === 412) return { ok: false, reason: 'lease_taken' };
    return { ok: false, reason: 'leader_write_failed' };
  }
  return { ok: true, leader: doc };
}

/* بازبینی در میانهٔ کار: اجاره هنوز مال من است؟ (شکست خواندن نامعلوم ⇒ fail-closed) */
async function held(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const r = await readLeader(cfg);
  if (r.err) return { ok: false, reason: r.err === 'leader_read_failed' ? 'leader_read_failed' : 'leader_lost' };
  const doc = r.doc;
  if (!doc || doc.server_id !== me) return { ok: false, reason: 'lease_taken' };
  if (!freshLeader(doc, nowMs)) return { ok: false, reason: 'lease_expired' };
  return { ok: true };
}

async function release(store, cfg) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  try {
    const doc = JSON.parse(await s3mem.get(cfg, key));
    if (doc && doc.server_id === me) await s3mem.remove(cfg, key);
  } catch (e) { /* نبود/خطا ⇒ هیچ */ }
}

module.exports = { LEADER_PATH, LEASE_MS, serverIdOf, acquire, heartbeat, held, release, supportsConditionalWrites, resetCapabilityCache };
