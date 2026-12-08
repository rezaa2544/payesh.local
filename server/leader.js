'use strict';
/* ═══════════════════════════════════════════════════════════════════
   پایلوت — قفل اجاره‌ای نویسندهٔ صندوقچه (single-writer fencing)

   چرا: صندوقچهٔ ابری بین «سرورهای مدرسه» مشترک است و B2/آروان PUT شرطی
   (ETag/if-match) نمی‌دهد ⇒ حذف کاملِ مسابقهٔ چندنویسنده در لایهٔ ذخیره‌سازی
   ممکن نیست. تصمیم معماری پایلوت (دستور جامع §۳):
     ۱) مرجع نوشتن = «یک» سرور مدرسهٔ فعال؛ بقیهٔ نمونه‌ها (بازیابی‌شده،
        آزمایشی) بدون اجارهٔ معتبر «هیچ» می‌نویسند (fail-closed).
     ۲) اجاره = `payesh/outbox/leader.json` با قلب‌تپش و TTL؛ پس از گرفتن،
        بازخوانی می‌شود تا نوشتنِ واقعی ثابت شود؛ در میانهٔ drain هم
        بازبینی می‌شود — از دست رفتن اجاره ⇒ توقف فوری.
     ۳) هم‌گرایی محتوایی حتی اگر دو نویسنده گذرا هم‌زمان شوند: هر اعمال از
        مسیر sync.push با رسید UID و قرارداد fingerprint می‌گذرد (همان
        محتوا ⇒ duplicate؛ محتوای متفاوت ⇒ رد صریح) و انتشار داده هم
        putIfChanged است. یعنی بدترین حالت گذرا «تلاش دوبارهٔ بی‌اثر» است،
        نه گم‌شدن یا دوبرابر شدن ثبت.

   کلیدها: outbox/leader.json  ← {v, server_id, acquired_at, heartbeat_at, ttl_ms}
   ═══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const s3mem = require('./s3mem');

const LEADER_PATH = 'outbox/leader.json';
const LEASE_MS = 10 * 60_000;

function keyOf(cfg, rel) {
  const p = String(cfg && cfg.prefix || '');
  return (p.endsWith('/') ? p : p ? p + '/' : '') + rel;
}

function serverIdOf(store) {
  /* شناسهٔ پایدارِ این نصب — در meta؛ اگر نبود ساخته و ماندگار می‌شود. */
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

/* گرفتن اجاره با اقتصاد ردیف ۱۹۸ (صندوقچهٔ نسخه‌بندی‌شده): اگر اجاره مال
   خودم و تازه است (قلب‌تپش از نیمهٔ عمرش نگذشته) ⇒ «بدون هیچ نوشتن» استفاده
   دوباره می‌شود؛ نوشتن فقط در گرفتنِ نخستین یا تازه‌سازیِ قلب‌تپش رخ می‌دهد.
   پس از راه‌اندازی دوبارهٔ سرور هم شناسهٔ نمونه از meta پایگاه می‌آید ⇒
   همانی است که بود ⇒ صفر نوشتن. اجارهٔ تازهٔ دیگری ⇒ رد (fail-closed). */
async function acquire(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  let doc = null;
  try { doc = JSON.parse(await s3mem.get(cfg, key)); }
  catch (e) { if (!e || e.status !== 404) return { ok: false, reason: 'leader_read_failed' }; }
  if (doc && freshLeader(doc, nowMs)) {
    if (doc.server_id !== me) {
      return { ok: false, reason: 'lease_held', holder: String(doc.server_id || ''), heartbeat_at: doc.heartbeat_at };
    }
    if (nowMs - Number(doc.heartbeat_at || 0) < LEASE_MS / 2) {
      return { ok: true, leader: doc, reused: true };
    }
  }
  const next = {
    v: 1,
    server_id: me,
    acquired_at: doc && doc.server_id === me ? Number(doc.acquired_at || nowMs) : nowMs,
    heartbeat_at: nowMs,
    ttl_ms: LEASE_MS,
  };
  try { await s3mem.put(cfg, key, JSON.stringify(next)); } catch (e) {
    return { ok: false, reason: 'leader_write_failed' };
  }
  let back = null;
  try { back = JSON.parse(await s3mem.get(cfg, key)); } catch (e) { return { ok: false, reason: 'leader_verify_failed' }; }
  if (!back || back.server_id !== me || back.heartbeat_at !== next.heartbeat_at) {
    return { ok: false, reason: 'lease_contended' };
  }
  return { ok: true, leader: next };
}

async function heartbeat(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  let doc = null;
  try { doc = JSON.parse(await s3mem.get(cfg, key)); } catch (e) { return { ok: false, reason: 'leader_lost' }; }
  if (!doc || doc.server_id !== me) return { ok: false, reason: 'lease_taken' };
  doc.heartbeat_at = nowMs;
  doc.ttl_ms = LEASE_MS;
  try { await s3mem.put(cfg, key, JSON.stringify(doc)); } catch (e) {
    return { ok: false, reason: 'leader_write_failed' };
  }
  return { ok: true, leader: doc };
}

/* بازبینی در میانهٔ کار: اجاره هنوز مال من است؟ (شکست خواندن نامعلوم ⇒ fail-closed) */
async function held(store, cfg, nowMs = Date.now()) {
  const me = serverIdOf(store);
  const key = keyOf(cfg, LEADER_PATH);
  let doc = null;
  try { doc = JSON.parse(await s3mem.get(cfg, key)); } catch (e) {
    if (e && e.status === 404) return { ok: false, reason: 'leader_lost' };
    return { ok: false, reason: 'leader_read_failed' };
  }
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

module.exports = { LEADER_PATH, LEASE_MS, serverIdOf, acquire, heartbeat, held, release };
