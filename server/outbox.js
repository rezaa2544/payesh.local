'use strict';
/* ═══════════════════════════════════════════════════════════════════
   صندوقچهٔ آفلاین — payesh/outbox/…

   چرا: مدرسه شب‌ها خاموش است. اگر کسی (در خانه) با گوشی یا رایانه
   چیزی ثبت کند، همان ثبت در صندوقچهٔ ابری (فقط «حافظه»، هیچ سروری)
   گذاشته می‌شود. اولین دستگاهی که روشن شود — هر دستگاهی که اجازهٔ
   نقش داشته باشد — صندوقچه را می‌خواند و ثبت‌ها را روی دادهٔ خودش
   اعمال می‌کند. نقش هر ثبت همیشه از پایگاه دادهٔ همان دستگاه خوانده
   می‌شود، پس محدودیت‌های نقش سر جای خودشان می‌مانند.

   ساختار صندوقچه (نسبت به پیشوند payesh/):
     outbox/pending/<uid>.json   ← ثبتی که هنوز اعمال نشده
     outbox/done/<uid>.json      ← نشان «اعمال شد» (جلوگیری از تکرار)
     outbox/state/<sid>.json     ← خلاصهٔ هر دانش‌آموز برای اولیا
   ═══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const path = require('path');
const s3mem = require('./s3mem');
const sync = require('./sync');
const policy = require('./policy');
const util = require('./util');
const tenantCtx = require('./tenant-context');
const leader = require('./leader');

const META = 'outbox:state';
/* ── پاکت امضاشده (F‑06) ─────────────────────────────────────────────
   هویت هر ثبت فقط از نشست/تیکت دستگاه و امضای همین سرور می‌آید.
   هر چیزی که کلاینت دربارهٔ user_id/role/tenant بگوید دور ریخته می‌شود. */
const ENVELOPE_V = 2;
const SIGN_KEY = 'outbox:sign-key';
const PENDING = 'outbox/pending/';
const DONE = 'outbox/done/';
const STATE = 'outbox/state/';
const MAX_ITEM_BYTES = 32 * 1024;
const MAX_DRAIN = 300;
const MAX_DEVICE_ITEMS = 200;
/* سقف تلاشِ آشتی برای هر UID (بازبینی مستقل P1-2): هر دورِ ناموفق یک
   شمارش؛ پس از سقف، uid دوباره push نمی‌شود (نه ردیف تعارض تازه، نه
   قحطی پنجرهٔ list) ولی ok:false و پاکت صادقانه می‌ماند. */
const RECONCILE_MAX_TRIES = 3;
const RECON_TRIES_META = 'outbox:reconcile_tries:v1';
function reconTries(store, uid, setTo) {
  let m = {};
  try { m = JSON.parse(store.getMeta(RECON_TRIES_META, '{}')) || {}; } catch (e) { m = {}; }
  if (uid === undefined) return m && typeof m === 'object' ? m : {};
  if (setTo == null) delete m[uid]; else m[uid] = setTo;
  try { store.setMeta(RECON_TRIES_META, JSON.stringify(m)); } catch (e) { /* noop */ }
  return m;
}
/* نقش‌هایی که اجازه دارند «سرور» شوند و صندوقچه را اعمال کنند */
const SERVER_ROLES = new Set(['manager', 'vice', 'teacher', 'staff']);

/* نوشتن فقط اگر محتوا عوض شده باشد — «هر ثانیه نوشتن» نباید پهنای‌باند بسوزاند.
   ردیف ۱۹۸: صندوقچه نسخه‌بندی دارد ⇒ هر نوشتنِ بی‌تغییر یک نسخهٔ تازه (حجم + درخواست) است.
   اثر انگشت‌ها در meta همین سرور ماندگار می‌شوند تا پس از هر راه‌اندازی دوباره (به‌روزرسانی،
   خاموش/روشن) همهٔ auth/ و data/person/ از نو نوشته نشوند (۹۵هزار نسخهٔ بیهوده). */
const PUT_HASH = new Map();
const PUT_HASH_META = 'outbox:put_hash:v1';
let hashStore = null;
let hashDirty = null;
const shortHash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 20);
function bindHashStore(store) {
  if (!store || hashStore === store) return;
  hashStore = store;
  try {
    const raw = store.getMeta(PUT_HASH_META, null);
    const m = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
    if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) if (typeof v === 'string' && !PUT_HASH.has(k)) PUT_HASH.set(k, v);
  } catch (e) { /* از نو */ }
}
function saveHashes() {
  if (!hashStore || hashDirty) return;
  hashDirty = setTimeout(() => {
    hashDirty = null;
    try { hashStore.setMeta(PUT_HASH_META, JSON.stringify(Object.fromEntries(PUT_HASH))); } catch (e) { /* دفعهٔ بعد */ }
  }, 2_000);
  hashDirty.unref?.();
}
function flushHashes() {
  if (hashDirty) { clearTimeout(hashDirty); hashDirty = null; }
  if (hashStore) { try { hashStore.setMeta(PUT_HASH_META, JSON.stringify(Object.fromEntries(PUT_HASH))); } catch (e) { /* noop */ } }
}
async function putIfChanged(cfg, key, text, stable) {
  /* کلید کش باید «صندوقچه + مسیر» باشد؛ وگرنه با عوض شدن صندوقچه،
     فایل به صندوقچهٔ تازه نوشته نمی‌شود. */
  const id = shortHash(String(cfg.endpoint || '') + '|' + String(cfg.bucket || '') + '|' + key);
  const h = shortHash(stable == null ? text : stable);
  if (PUT_HASH.get(id) === h) return false;
  await s3mem.put(cfg, key, text);
  PUT_HASH.set(id, h);
  saveHashes();
  return true;
}
function forgetPutHashes() {
  PUT_HASH.clear();
  flushHashes();
}

function keyOf(cfg, rel) {
  return String(cfg.prefix || 'payesh/') + rel;
}

/* ── پاکت امضاشده: تنها شکل قابل‌اعتماد نوشتن در صندوقچه ─────────── */
/* مستأجرِ همین نصب/دستگاه — فقط از پیکربندی سرور، هرگز از درخواست */
function serverTenant(store) {
  const meta = Number(store.getMeta('tenant_school_id', null));
  if (Number.isFinite(meta) && meta > 0) return meta;
  const env = Number(process.env.PAYESH_SCHOOL_ID);
  if (Number.isFinite(env) && env > 0) return env;
  return 1;
}

/* کلید امضا به ازای هر مستأجر: پاکتِ مستأجر A با کلید مستأجر B معتبر نیست */
function tenantKeyName(tid) {
  return SIGN_KEY + ':' + Number(tid);
}
function signKey(store, tenantId) {
  const tid = Number(tenantId);
  if (!Number.isFinite(tid) || tid <= 0) return null;
  const rec = store.getMeta(tenantKeyName(tid), null);
  if (rec && rec.secret) return rec.secret;
  const secret = crypto.randomBytes(32).toString('hex');
  store.setMeta(tenantKeyName(tid), { secret, created_at: new Date().toISOString(), tenant_id: tid });
  return secret;
}
/* فقط خواندن — بررسی امضا هرگز کلید نمی‌سازد (fail-closed) */
function existingSignKey(store, tenantId) {
  const rec = store.getMeta(tenantKeyName(tenantId), null);
  return rec && rec.secret ? rec.secret : null;
}

/* فقط همین چند میدان امضا می‌شوند؛ ادعاهای هویتی کلاینت در فهرست نیستند */
function canonicalEnvelope(env) {
  return JSON.stringify({
    v: ENVELOPE_V,
    user_id: Number(env.user_id),
    role: String(env.role || ''),
    tenant_id: Number(env.tenant_id),
    school_id: Number(env.school_id),
    device_id: String(env.device_id || ''),
    issued_at: String(env.issued_at || ''),
    items: (env.items || []).map(i => ({ uid: String(i.uid || ''), op: i.op || null })),
  });
}

function envelopeMac(store, env) {
  const key = signKey(store, env.tenant_id);
  if (!key) return '';
  return crypto.createHmac('sha256', key).update(canonicalEnvelope(env)).digest('base64url');
}

/* هر ثبت فقط میدان‌های عملیاتی را نگه می‌دارد؛ user_id/role/tenant از بدنهٔ
   کلاینت هرگز در پاکت نمی‌نشیند. */
function cleanItems(items) {
  const out = [];
  for (const raw of (Array.isArray(items) ? items : [])) {
    if (!raw || !raw.op || !raw.op.collection) continue;
    const uid = String(raw.uid || '').slice(0, 80);
    if (!uid) continue;
    const op = {
      collection: String(raw.op.collection || '').slice(0, 60),
      type: raw.op.type === 'del' ? 'del' : 'put',
      id: raw.op.id == null ? null : Number(raw.op.id),
      /* F‑06: هر میدان مستأجر که کلاینت داخل داده گذاشته باشد حذف می‌شود؛
         مهرِ مستأجر فقط در لایهٔ اعمال (sync/tenant-context) زده می‌شود. */
      data: tenantCtx.sanitize(raw.op.data && typeof raw.op.data === 'object' ? raw.op.data : {}),
    };
    if (raw.op.base_version != null) op.base_version = Number(raw.op.base_version);
    if (op.type === 'put' && raw.op.base_device) op.base_device = String(raw.op.base_device).slice(0, 60);
    out.push({ uid, op, created_at: raw.created_at || new Date().toISOString() });
  }
  return out;
}

function buildEnvelope(store, { user, device, items }) {
  /* F‑06: مستأجر پاکت فقط از رکورد کاربر در پایگاه‌داده می‌آید */
  const tenantId = Number(user.tenant_id != null ? user.tenant_id : (user.school_id != null ? user.school_id : 1));
  const env = {
    v: ENVELOPE_V,
    user_id: Number(user.id),
    role: String(user.role || ''),
    tenant_id: tenantId,
    school_id: tenantId,
    device_id: String(device || '').slice(0, 60),
    issued_at: new Date().toISOString(),
    items: cleanItems(items),
  };
  env.sig = envelopeMac(store, env);
  return env;
}

/* بررسی امضا + هویتِ سمت‌سرور. نتیجهٔ نامعتبر ⇒ null (fail-closed) */
function verifyEnvelope(store, doc) {
  if (!doc || Number(doc.v) !== ENVELOPE_V || typeof doc.sig !== 'string') return null;
  const env = {
    v: ENVELOPE_V,
    user_id: Number(doc.user_id),
    role: String(doc.role || ''),
    tenant_id: Number(doc.tenant_id),
    school_id: Number(doc.school_id),
    device_id: String(doc.device_id || ''),
    issued_at: String(doc.issued_at || ''),
    items: Array.isArray(doc.items) ? doc.items : [],
    sig: String(doc.sig),
  };
  if (!env.user_id || !env.items.length || !env.tenant_id) return null;
  const key = existingSignKey(store, env.tenant_id);
  if (!key) return null;
  const a = Buffer.from(env.sig);
  const b = Buffer.from(crypto.createHmac('sha256', key).update(canonicalEnvelope(env)).digest('base64url'));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return env;
}

/* ── پذیرش پاکت در drain: امضا + تعلق مستأجر (هر دو لازم) ─────────────
   پاکتِ امضاشده برای مستأجر دیگر، حتی اگر امضایش درست باشد، در این نصب
   اعمال نمی‌شود (سناریوی صندوقچهٔ مشترک بین دو استقرار). */
function acceptEnvelope(store, doc) {
  const env = verifyEnvelope(store, doc);
  if (!env) return { ok: false, reason: 'client_identity_untrusted' };
  const here = serverTenant(store);
  if (Number(env.tenant_id) !== Number(here) || Number(env.school_id) !== Number(here)) {
    return { ok: false, reason: 'cross_tenant', env, expected: here };
  }
  return { ok: true, env };
}

/* ادعاهای هویتیِ کلاینت که هرگز به پاکت راه نمی‌یابند (برای گزارش) */
function ignoredClaims(claims) {
  const out = [];
  if (!claims || typeof claims !== 'object') return out;
  for (const [where, obj] of Object.entries(claims)) {
    if (!obj || typeof obj !== 'object') continue;
    for (const f of ['user_id', 'userId', 'role', 'tenant_id', 'tenantId', 'school_id', 'schoolId',
      'x-user-id', 'x-tenant-id', 'x-school-id']) {
      if (Object.prototype.hasOwnProperty.call(obj, f)) out.push(where + '.' + f);
    }
  }
  return out;
}

/* ── پذیرش ثبت از گوشی/کلاینت: هویت از actor (نشست یا تیکت) ──────── */
async function submit(store, { user, device, items, claims } = {}) {
  if (!user) return { ok: false, error: 'unauthorized' };
  const clean = cleanItems(items);
  if (!clean.length) return { ok: true, accepted: 0, skipped: 'empty' };
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', accepted: 0 };
  const dev = String(device || 'unknown').slice(0, 60);
  /* پایلوت: نام «یکتا» برای هر فراخوان — نه فایل ثابتِ هر دستگاه.
     قبلاً read/merge/write روی device-<دستگاه>.json بود: دو submit هم‌زمان
     یکدیگر را رونویسی می‌کردند (آخرین‌نویس برنده ⇒ گم‌شدن ثبت‌ها)، پاکتِ
     ناخوانای موجود «خالی» فرض و رونویسی می‌شد و سقف ۲۰۰ با slice(-N)
     بی‌سروصدا قدیمی‌ها را می‌انداخت. حالا هر فراخوان پاکت(های) خودش را
     می‌نویسد؛ ادغام و dedup فقط در drain و با نشان done/ و رسید UID رخ
     می‌دهد؛ بیش از سقف ⇒ چند پاکت، بدون هیچ حذف خاموشی. */
  const stamp = Date.now().toString(36);
  const files = [];
  let accepted = 0;
  const chunks = chunkItems(clean);
  for (let ci = 0; ci < chunks.length; ci++) {
    const env = buildEnvelope(store, { user, device: dev, items: chunks[ci] });
    const name = 'device-' + safeName(dev) + '-' + stamp + '-' +
      crypto.randomBytes(4).toString('hex') + (chunks.length > 1 ? '-' + ci : '') + '.json';
    const key = keyOf(cfg, PENDING + name);
    try {
      await s3mem.put(cfg, key, JSON.stringify(env));
    } catch (e) {
      writeMeta(store, { last_error: 'submit: ' + String((e && e.message) || e).slice(0, 120) });
      return { ok: false, error: 'submit_failed', accepted, files };
    }
    accepted += env.items.length;
    files.push(name);
  }
  writeMeta(store, { last_publish: new Date().toISOString() });
  /* F‑06: هر ادعای هویتی کلاینت گزارش می‌شود تا «نادیده گرفته شد» قابل اثبات باشد */
  const ignored = ignoredClaims(claims);
  return { ok: true, accepted, pending: accepted, device_file: keyOf(cfg, PENDING + files[0]), files,
    uids: clean.map(i => i.uid), ignored_claims: ignored };
}

function readMeta(store) {
  try {
    const raw = JSON.parse(store.getMeta(META, '{}')) || {};
    return {
      last_drain: raw.last_drain || null,
      last_publish: raw.last_publish || null,
      last_snapshot: raw.last_snapshot || null,
      applied_total: Number(raw.applied_total || 0),
      pending_remote: Number(raw.pending_remote || 0),
      last_error: raw.last_error || null,
    };
  } catch (e) {
    return { last_drain: null, last_publish: null, last_snapshot: null, applied_total: 0, pending_remote: 0, last_error: null };
  }
}

function writeMeta(store, patch) {
  const next = Object.assign(readMeta(store), patch || {});
  try { store.setMeta(META, JSON.stringify(next)); } catch (e) { /* noop */ }
  return next;
}

async function cloud(store) {
  try {
    const c = await s3mem.ensureBucket(store);
    return c && c.enabled ? c : null;
  } catch (e) {
    return null;
  }
}

function newUid(prefix) {
  return (prefix || 'ob') + '-' + Date.now().toString(36) + '-' +
    Math.random().toString(36).slice(2, 8);
}

/* ── نوشتن ثبت‌ها در صندوقچه ─────────────────────────────────────────
   ردیف ۲۱۲: پیش‌تر هر ردیف یک فایل جدا و **بی‌امضای** v1 بود (outbox/pending/<uid>.json) —
   یعنی هر ردیف ≈ ۴ درخواست (PUT، و در drain: GET + PUT قرنطینه + DELETE) و هیچ‌وقت هم اعمال
   نمی‌شد چون drain فقط پاکت امضاشدهٔ v2 را می‌پذیرد (F‑06). حالا هر فراخوان = یک پاکت امضاشده
   (همان buildEnvelope مسیر submit) با همهٔ ردیف‌ها: outbox/pending/sync-<دستگاه>-<زمان>-<تصادفی>.json
   (بیش از MAX_DEVICE_ITEMS ردیف یا MAX_ENVELOPE_BYTES ⇒ چند پاکت). */
const MAX_ENVELOPE_BYTES = 1024 * 1024;
const safeName = (x) => String(x || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'server';

function chunkItems(items, { maxItemBytes = MAX_ITEM_BYTES, maxEnvelopeBytes = MAX_ENVELOPE_BYTES } = {}) {
  const chunks = [];
  let cur = [], bytes = 0;
  for (const it of items) {
    const b = Buffer.byteLength(JSON.stringify(it));
    if (b > maxItemBytes || b > maxEnvelopeBytes) continue;
    if (cur.length && (cur.length >= MAX_DEVICE_ITEMS || bytes + b > maxEnvelopeBytes)) { chunks.push(cur); cur = []; bytes = 0; }
    cur.push(it); bytes += b;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

async function publish(store, items, actor) {
  /* F‑06: هویت از فراخوانِ سمت‌سرور (نشست یا پاکت امضاشده) می‌آید */
  if (!actor || !actor.user) return { ok: false, error: 'unauthorized', count: 0 };
  const list = (Array.isArray(items) ? items : [items]).filter(Boolean)
    .map(it => Object.assign({}, it, { uid: String(it.uid || '').slice(0, 80) || newUid() }));
  const clean = cleanItems(list);
  if (!clean.length) return { ok: true, count: 0, skipped: 'empty' };
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', count: 0 };
  const device = (list.find(it => it.device_id) || {}).device_id || 'server';
  let count = 0;
  const files = [];
  for (const chunk of chunkItems(clean)) {
    const env = buildEnvelope(store, { user: actor.user, device, items: chunk });
    const name = 'sync-' + safeName(device) + '-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex') + '.json';
    try {
      await s3mem.put(cfg, keyOf(cfg, PENDING + name), JSON.stringify(env));
      count += env.items.length; files.push(name);
    } catch (e) {
      writeMeta(store, { last_error: 'publish: ' + String(e.message || e).slice(0, 120) });
      return { ok: false, error: 'publish_failed', detail: String(e.message || e).slice(0, 160), count, files };
    }
  }
  if (count) writeMeta(store, { last_publish: new Date().toISOString() });
  return { ok: true, count, files };
}

/* آینه‌کردن ثبت‌های تازه‌ای که همین دستگاه اعمال کرده — تا اگر دستگاه
   دیگری «مدرسه» باشد، همان‌ها را هم ببیند. تکرارشدن ضرری ندارد چون هر
   ثبت شناسهٔ یکتا دارد. */
async function mirror(store, actor, ops, ctx) {
  if (!Array.isArray(ops) || !ops.length) return { ok: true, count: 0 };
  if (!SERVER_ROLES.has(actor.role)) return { ok: true, count: 0, skipped: 'role' };
  return publish(store, ops.map(op => ({
    uid: op && op.uid,
    device_id: ctx && ctx.device_id ? ctx.device_id : null,
    op: { collection: op.collection, type: op.type === 'del' ? 'del' : 'put', id: op.id, data: op.data, base_device: ctx && ctx.device_id },
  })), actor);
}

/* ── خواندن صندوقچه و اعمال آن ───────────────────────────────────── */
async function drain(store, { limit = MAX_DRAIN } = {}) {
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', checked: 0, applied: 0 };
  /* فهرست صندوقچه گاهی یک لحظه قطع می‌شود؛ سه بار تلاش می‌کنیم تا یک
     اتصالِ لرزان، ثبت‌های خانه را «انگار خالی» نشان ندهد. */
  let listing = null, listErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      listing = await s3mem.list(cfg, { prefix: keyOf(cfg, PENDING), max: limit });
      break;
    } catch (e) {
      listErr = e;
      if (attempt < 2) await new Promise(r => setTimeout(r, attempt === 0 ? 250 : 800));
    }
  }
  if (!listing) {
    writeMeta(store, { last_error: 'list: ' + String((listErr && listErr.message) || listErr).slice(0, 120) });
    return {
      ok: false, error: 'list_failed', checked: 0, applied: 0, skipped: 0, rejected: 0,
      detail: String((listErr && listErr.message) || listErr).slice(0, 160),
    };
  }

  /* پایلوت (§۳): نویسندهٔ یکتا — اعمال صندوقچه فقط با اجارهٔ معتبر؛ بدون آن
     fail-closed (هیچ ثبت خوانده و اعمال نمی‌شود). تصمیم معماری: مرجع نوشتنِ
     پایلوت یک سرور مدرسهٔ فعال است؛ نمونه‌های بازیابی‌شده/آزمایشی بدون اجاره
     «هیچ» می‌نویسند. هم‌گرایی محتوایی هم با رسید UID/fingerprint تضمین است. */
  const lease = await leader.acquire(store, cfg);
  if (!lease.ok) {
    writeMeta(store, { last_error: 'drain: not_leader (' + lease.reason + ')' });
    return { ok: false, error: 'not_leader', reason: lease.reason, holder: lease.holder || null,
      checked: 0, applied: 0, skipped: 0, rejected: 0 };
  }
  const out = { ok: true, checked: 0, applied: 0, skipped: 0, rejected: 0, details: [] };
  /* P0-5: اجارهٔ بی‌fence (مجوزِ صریحِ عملیاتی) در نتیجه دیداری می‌ماند — نه پنهان */
  if (lease.unfenced) out.unfenced = true;
  try {
    for (const row of listing.keys) {
      /* در میانهٔ drain هم اجاره بازبینی می‌شود؛ از دست رفت ⇒ توقف فوری (fail-closed). */
      const h = await leader.held(store, cfg);
      if (!h.ok) { out.leader_lost = h.reason; out.ok = false; break; }
      const key = row.key;
    if (!/\.json$/.test(key)) continue;
    out.checked++;
    /* ── P0-1 (دستور مالک ۲۰۲۶-۱۲-۰۸): جداسازی کامل انواع شکستِ خواندن ──
       ۴۰۴ِ خودِ شیء = «واقعاً برداشته شده»؛ هر خطای دیگرِ GET (۴۰۳/۴۲۹/۵xx/
       timeout/قطعی/پاسخ نامعلوم) = «نامعلوم» ⇒ پاکت سرجایش می‌ماند و دور
       fail-closed گزارش می‌شود — هرگز حذف یا قرنطینهٔ خالی. بایت‌های
       دریافت‌شدهٔ ناسالم (JSON خراب) اول با بایتِ خامِ قابل‌بازیابی قرنطینه
       می‌شوند و فقط پس از اثباتِ ذخیرهٔ کامل، pending آزاد می‌شود. */
    let text = null;
    /* ── P0-C (دستور نهایی مالک): بایتِ خام پیش از هر تفسیر متنی ──
       متن‌گشایی UTF-8 بایت‌های نامعتبر را پیش از رسیدن به JSON.parse
       خراب می‌کند؛ برای قرنطینهٔ «بیت‌به‌بیت»، اول بایت را می‌خوانیم
       (getRaw) و متن فقط برداشتی از همان بایت است. */
    let rawBuf = null;
    try {
      if (typeof s3mem.getRaw === 'function') {
        const rr = await s3mem.getRaw(cfg, key);
        rawBuf = rr && rr.bytes ? Buffer.from(rr.bytes) : Buffer.from(String(rr && rr.text), 'utf8');
      } else {
        text = await s3mem.get(cfg, key);
        rawBuf = Buffer.from(String(text), 'utf8');
      }
      text = rawBuf.toString('utf8');
    } catch (e) {
      if (e && e.status === 404) { out.skipped++; continue; }
      out.rejected++;
      out.read_failed = (out.read_failed || 0) + 1;
      out.ok = false;
      const cls = (e && e.status === 403) ? 'forbidden' : (e && e.status === 429) ? 'rate_limited'
        : (e && e.status >= 500) ? 'server_error' : (e && e.kind === 'network') ? 'network' : 'unknown';
      out.details.push({ key: path.basename(key), read_failed: true, error_class: cls });
      writeMeta(store, { last_error: 'drain: read_failed (' + cls + ') ' + String((e && e.message) || e).slice(0, 80) });
      continue;
    }
    let doc = null;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      out.rejected++;
      out.unreadable = (out.unreadable || 0) + 1;
      /* اول قرنطینه با بایتِ خامِ واقعی (بیت‌به‌بیت — P0-C)؛ حذف pending
         فقط پس از ذخیرهٔ مؤثر */
      let stored = false;
      try {
        await s3mem.put(cfg, keyOf(cfg, 'outbox/quarantine/' + path.basename(key)),
          JSON.stringify({ reason: 'corrupt_json', error: String((e && e.message) || e).slice(0, 120),
            quarantined_at: new Date().toISOString(), raw_b64: rawBuf.toString('base64') }));
        stored = true;
      } catch (e2) { stored = false; }
      if (stored) {
        try { await s3mem.remove(cfg, key); } catch (e3) { stored = false; }
      }
      if (!stored) {
        out.quarantine_write_failed = (out.quarantine_write_failed || 0) + 1;
        out.ok = false;
        /* فایل pending می‌ماند — مسیر بازیابی هرگز بسته نمی‌شود */
      }
      continue;
    }
    /* ── F‑06: فقط پاکتِ امضاشدهٔ همین سرور پذیرفته می‌شود ────────────
       هویت (کاربر/نقش/مستأجر) از پاکتِ امضاشده می‌آید. هر فایل بدون امضای
       معتبر — از جمله فایل‌های قدیمی v1 که user_id را کلاینت نوشته — قرنطینه
       می‌شود و هرگز اعمال نمی‌گردد (بدون حذف: برای بازرسی نگه داشته می‌شود). */
    const verdict = acceptEnvelope(store, doc);
    const env = verdict.ok ? verdict.env : null;
    if (!env) {
      out.rejected++;
      if (verdict.reason === 'cross_tenant') out.cross_tenant = (out.cross_tenant || 0) + 1;
      else out.untrusted = (out.untrusted || 0) + 1;
      try {
        await s3mem.put(cfg, keyOf(cfg, 'outbox/quarantine/' + path.basename(key)),
          JSON.stringify({ reason: verdict.reason, expected_tenant: verdict.expected || null,
            quarantined_at: new Date().toISOString(), raw: doc }));
        await s3mem.remove(cfg, key);
      } catch (e) { /* اگر قرنطینه نشد، فایل می‌ماند و دفعهٔ بعد هم رد می‌شود */ }
      continue;
    }

    const user = store.get('users', Number(env.user_id));
    if (!user || user.active === 0 || user.active === false) {
      /* پایلوت: حذف خاموش ممنوع — ثبتِ ردشده با پاکت کاملش قرنطینه می‌شود تا
         قابل بازرسی بماند (چه «نبود کاربر» چه «غیرفعال»). */
      out.rejected++;
      try {
        await s3mem.put(cfg, keyOf(cfg, 'outbox/quarantine/' + path.basename(key)),
          JSON.stringify({ reason: 'user_inactive', user_id: env.user_id,
            quarantined_at: new Date().toISOString(), raw: doc }));
        await s3mem.remove(cfg, key);
      } catch (e) { /* اگر قرنطینه نشد، فایل می‌ماند و دفعهٔ بعد هم رد می‌شود */ }
      continue;
    }
    /* نقش و مستأجر از خودِ کاربرِ پایگاه داده خوانده می‌شود، نه از پاکت هم */
    const actor = { user, role: policy.permRole(user.role), device: null };

    /* پایلوت: فایل پاکت فقط وقتی حذف می‌شود که «همهٔ» نشان‌های done/ نوشته
       شده باشند؛ در غیر این صورت می‌ماند و drain دوباره از نشان‌ها و رسید
       UID عبور می‌کند. حذف با نشانِ ننوشته = گم‌شدن مسیر تلاش دوباره. */
    let pendingAllDone = true;
    for (const item of env.items) {
      const uid = String((item && item.uid) || '').slice(0, 80);
      if (!uid || !item.op) { out.skipped++; continue; }

      const doneKey = keyOf(cfg, DONE + uid + '.json');
      /* ردیف ۲۱۲: همین سرور این ثبت را خودش اعمال کرده (مثلاً آینهٔ /api/sync خودش) ⇒ بی هیچ
         درخواستی به صندوقچه رد می‌شود. نشان done/ فقط برای سرور دیگری است که آن را ندیده.
         P0-2: پیش از آزادکردن پاکتِ pending، نشانِ مشترک done/ «پس‌گفته» می‌شود تا سرورِ
         دیگر یا پایگاهِ بازگردانی‌شدهٔ قدیمی‌تر (بدون رسید محلی) هم بازدارد — شکستِ
         نوشتن نشان ⇒ pending می‌ماند و شمرده می‌شود (مسیر بازیابی باز). */
      if (typeof store.syncSeen === 'function' && store.syncSeen(uid)) {
        out.skipped++;
        out.seen_local = (out.seen_local || 0) + 1;
        if (!(await markDone(store, cfg, doneKey, uid, 'seen_local'))) {
          out.done_write_failed = (out.done_write_failed || 0) + 1;
          out.ok = false;
          pendingAllDone = false;
        }
        continue;
      }

      /* یک‌بار اعمال شده؟ پایلوت: «خطای خواندن» ≠ «نبود». ۴۰۴ یعنی واقعاً
         نشان نیست؛ هر خطای دیگر (قطعی/۵xx) یعنی نامعلوم ⇒ fail-closed:
         دوباره اعمال نمی‌شود (تکرار ممنوع) و شمرده می‌شود تا دفعهٔ بعد
         دیده شود. */
      let already = false, doneReadErr = null, reconciledAttempt = false;
      try {
        const marker = await s3mem.get(cfg, doneKey);
        already = !!marker;
      } catch (e) {
        if (!e || e.status !== 404) doneReadErr = e;
      }
      if (doneReadErr) { out.skipped++; out.done_read_failed = (out.done_read_failed || 0) + 1; pendingAllDone = false; continue; }

      if (already) {
        /* ── P0-B (دستور نهایی مالک): نشان done ≠ اثباتِ اثر در «این» پایگاه ──
           اثر و رسید در SQLite در یک تراکنش‌اند؛ اگر نشان باشد ولی رسیدِ
           محلی نباشد، یعنی این پایگاه هرگز اثر را ندیده (restore از
           پشتیبانِ قدیمی‌تر) — skipِ خاموش یعنی از دست رفتن اثر در همین
           پایگاه. آشتی: دوباره اعمال می‌کنیم (رسیدِ محلی همان UID دوباره
           اعمالی را نمی‌پذیرد؛ تعارض واقعی با سازوکار تعارض sync حل
           می‌شود) و نشان را با نتیجهٔ خودمان بازنویسی می‌کنیم. اگر اعمال
           رد شد، نشانِ موجود سرجایش می‌ماند و نتیجه صریح گزارش می‌شود.
           بازبینی مستقل (P1 دوم): آشتیِ همیشه‌ناموفق نباید در «هر دور»
           ردیف تعارض تازه بسازد و صف را قحطی کند ⇒ سقف تلاش (۳ دور) با
           شمارندهٔ پایدار در meta؛ پس از آن uid دیگر push نمی‌شود ولی
           ok:false و پاکت صادقانه می‌ماند (decisión انسانی در ردیف تعارض). */
        if (typeof store.syncSeen === 'function' && store.syncSeen(uid)) { out.skipped++; continue; }
        const tries = reconTries(store);
        if (Number(tries[uid] || 0) >= RECONCILE_MAX_TRIES) {
          out.reconcile_exhausted = (out.reconcile_exhausted || 0) + 1;
          out.reconcile_failed = (out.reconcile_failed || 0) + 1;
          pendingAllDone = false;
          out.ok = false;
          continue;
        }
        reconTries(store, uid, Number(tries[uid] || 0) + 1);
        reconciledAttempt = true;
        out.reconciled = (out.reconciled || 0) + 1;
      }

      /* تغییر رمز از روی گوشی: فقط «نسخهٔ قابل‌بررسی» (PBKDF2) و فقط برای
         خودِ همان کاربرِ پاکت پذیرفته می‌شود. پایلوت: تغییر + audit + نشان
         UID در «یک» تراکنش SQLite — شکستِ هر نقطه = هیچ (نه رمز عوض، نه
         audit بدون تغییر، نه ثبت بی‌نشان)؛ verifier هرگز در لاگ نمی‌رود. */
      const opData = (item.op && item.op.data) || {};
      const verifier = opData.__password_verifier;
      if (item.op.collection === 'users' && verifier && Number(item.op.id) === Number(user.id)) {
        try {
          store.withWriteTx(() => {
            store.update('users', Number(item.op.id), { password_hash: String(verifier), phone_hash: String(verifier) });
            store.audit({ user_id: user.id, role: user.role, action: 'password_change_phone', collection: 'users', record_id: Number(item.op.id) });
            store.syncMark(uid, user.id, { fingerprint: sync.uidFingerprintRecord(Object.assign({}, item.op, { uid })), ack: { ok: true } });
          });
        } catch (e) {
          out.rejected++;
          /* P0-B/بازبینی مستقل: شکستِ آشتیِ تغییر رمز هم مثل مسیر عمومی —
             پاکت آزاد نمی‌شود، ok:false و reconcile_failed صریح (نه بلعیدن بی‌سروصدا). */
          if (reconciledAttempt) {
            out.reconcile_failed = (out.reconcile_failed || 0) + 1;
            pendingAllDone = false;
            out.ok = false;
          }
          out.details.push({ uid, applied: false, reconciled: reconciledAttempt === true, rejected: [{ error: 'password_change_failed' }] });
          continue;
        }
        out.applied++;
        reconTries(store, uid, null); /* اعمال موفق ⇒ شمارندهٔ آشتی پاک می‌شود */
        if (!(await markDone(store, cfg, doneKey, uid, 'password'))) {
          pendingAllDone = false;
          out.ok = false; /* P0-2: شکست نشان = موفقیت ساختگی ممنوع */
          out.done_write_failed = (out.done_write_failed || 0) + 1;
        }
        continue;
      }

      const op = Object.assign({}, item.op, { uid });
      const res = sync.push(store, actor, { ops: [op] }, { device_id: env.device_id || null, outbox: true });
      const okItem = (res.applied || []).length > 0;
      if (okItem) { out.applied++; reconTries(store, uid, null); /* اعمال موفق ⇒ شمارندهٔ آشتی پاک */ }
      else out.rejected++;
      out.details.push({ uid, applied: okItem, reconciled: reconciledAttempt === true, rejected: res.rejected || [] });
      /* P0-B: آشتیِ ناموفق ⇒ نشانِ «اعمال‌شدهٔ» اصلی حفظ می‌شود و پاکت
         می‌ماند تا مسیر آشتی باز بماند (بازنویسی با «rejected» اثرِ
         سرور دیگر را پنهان می‌کند) */
      if (!okItem && reconciledAttempt) {
        out.reconcile_failed = (out.reconcile_failed || 0) + 1;
        pendingAllDone = false;
        out.ok = false;
        continue;
      }
      if (!(await markDone(store, cfg, doneKey, uid, okItem ? 'applied' : 'rejected'))) {
        pendingAllDone = false;
        out.ok = false; /* P0-2: شکست نشان = موفقیت ساختگی ممنوع */
        out.done_write_failed = (out.done_write_failed || 0) + 1;
      }
    }

    if (pendingAllDone) {
      try { await s3mem.remove(cfg, key); } catch (e) { /* */ }
    }
    }
  } finally {
    /* رهاسازی صریح انجام نمی‌شود (حذف = نسخهٔ تازه در صندوقچهٔ نسخه‌بندی‌شده،
       قانون ردیف ۱۹۸)؛ اجاره در سقف TTL خودش می‌میرد و دور بعدیِ همین سرور
       «بدون نوشتن» از آن استفاده دوباره می‌کند. */
  }

  const prev = readMeta(store);
  writeMeta(store, {
    last_drain: new Date().toISOString(),
    applied_total: prev.applied_total + out.applied,
    pending_remote: Math.max(0, listing.keys.length - out.checked),
    last_error: null,
  });
  if (out.applied) {
    try {
      store.audit({ role: 'system', action: 'outbox_drain', collection: 'system', after: { applied: out.applied, checked: out.checked } });
    } catch (e) { /* noop */ }
  }
  return out;
}

async function markDone(store, cfg, key, uid, result) {
  try {
    await s3mem.put(cfg, key, JSON.stringify({ uid, result, at: new Date().toISOString() }));
    return true;
  } catch (e) {
    /* پایلوت: شکست نشان بی‌سروصدا بلعیده نمی‌شود — meta یادداشت می‌شود و
       فراخوان (drain) فایل pending را نگه می‌دارد و شمرده گزارش می‌کند. */
    writeMeta(store, { last_error: 'mark_done: ' + String((e && e.message) || e).slice(0, 120) });
    return false;
  }
}

/* ── خلاصهٔ هر دانش‌آموز برای اولیا (فقط چند عدد، بدون متن پرونده) ── */
function summary(store, student) {
  const rows = (collection) => {
    try {
      return (store.all(collection) || []).filter(r => Number(r.student_id) === Number(student.id));
    } catch (e) { return []; }
  };
  const attendance = rows('attendance');
  const absents = attendance.filter(a => String(a.status || '') === 'absent').length;
  const grades = rows('grades');
  const lastGrade = grades.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
  const leaves = rows('leaves');
  const pendingLeaves = leaves.filter(l => !l.status || String(l.status) === 'pending').length;
  return {
    v: 1,
    student_id: student.id,
    name: student.name || '',
    at: new Date().toISOString(),
    attendance: { total: attendance.length, absents },
    grades: { count: grades.length, last: lastGrade ? { date: lastGrade.date || null, value: lastGrade.value != null ? lastGrade.value : null } : null },
    leaves: { pending: pendingLeaves },
  };
}

async function pushSnapshot(store, { students } = {}) {
  bindHashStore(store);
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', count: 0 };
  /* پایلوت: خلاصهٔ دانش‌آموزان هم فایلِ تجمیعیِ هر دانش‌آموز است — با اجاره. */
  const lease = await leader.acquire(store, cfg);
  if (!lease.ok) return { ok: false, error: 'not_leader', reason: lease.reason, count: 0 };
  let list = students;
  if (!Array.isArray(list)) {
    try { list = (store.all('users') || []).filter(u => u.role === 'student'); } catch (e) { list = []; }
  }
  let count = 0;
  try {
    for (const st of list) {
      if (!st || st.id == null || st.role !== 'student') continue;
      try {
        /* ردیف ۱۹۸: «at» هر بار تازه است ⇒ مقایسه بدون آن (وگرنه هر ۳ دقیقه همهٔ دانش‌آموزان دوباره نوشته می‌شدند:
           ۵۸۷هزار نسخه در صندوقچهٔ واقعی) */
        const sum = summary(store, st);
        const stable = JSON.stringify(Object.assign({}, sum, { at: null }));
        if (await putIfChanged(cfg, keyOf(cfg, STATE + st.id + '.json'), JSON.stringify(sum), stable)) count++;
      } catch (e) {
        writeMeta(store, { last_error: 'snapshot: ' + String(e.message || e).slice(0, 120) });
        break;
      }
    }
  } finally {
    /* بدون رهاسازی صریح — اقتصاد ردیف ۱۹۸ (توضیح در drain). */
  }
  if (count) writeMeta(store, { last_snapshot: new Date().toISOString() });
  return { ok: true, count };
}

async function readSnapshot(store, studentId) {
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud' };
  try {
    const text = await s3mem.get(cfg, keyOf(cfg, STATE + Number(studentId) + '.json'));
    return { ok: true, snapshot: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: 'not_found' };
  }
}

/* ── وضعیت برای رابط کاربری ──────────────────────────────────────── */
async function state(store) {
  const meta = readMeta(store);
  const cfg = await cloud(store);
  let pending = null;
  if (cfg) {
    try {
      const l = await s3mem.list(cfg, { prefix: keyOf(cfg, PENDING), max: 1 });
      pending = l.keys.length;
    } catch (e) { pending = null; }
  }
  return {
    ok: true,
    cloud: !!cfg,
    bucket: cfg ? cfg.bucket : null,
    pending,
    last_drain: meta.last_drain,
    last_publish: meta.last_publish,
    last_snapshot: meta.last_snapshot,
    applied_total: meta.applied_total,
    last_error: meta.last_error,
    roles: Array.from(SERVER_ROLES),
  };
}

/* ── خودکار: اولین دستگاهی که روشن است، هر چند دقیقه صندوقچه را می‌کشد ── */
let timer = null;
let running = false;
function start(store, { everyMs = 3 * 60_000 } = {}) {
  if (timer) clearInterval(timer);
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const cfg = await cloud(store);
      if (cfg) {
        await drain(store);
        await pushSnapshot(store);
        await publishAll(store);
      }
    } catch (e) {
      writeMeta(store, { last_error: String(e.message || e).slice(0, 120) });
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 40_000).unref?.();
  timer = setInterval(tick, everyMs);
  timer.unref?.();
  return { ok: true, everyMs };
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  flushHashes();
}


/* ═══════════════════════════════════════════════════════════════════
   نسخهٔ گوشی (بدون سرور): برنامهٔ اندروید/ویندوز خودش «کل برنامه» است؛
   پس باید هم بتواند شماره+رمز را خودش بررسی کند و هم دادهٔ لازم را
   داشته باشد. هر دو در همان صندوقچهٔ ابری منتشر می‌شوند:

     auth/<phone>.json       ← برای بررسی رمز روی گوشی (PBKDF2)
     data/core.json          ← کلاس‌ها، درس‌ها، برنامه، اطلاعیه‌ها، فهرست نام‌ها
     data/person/<id>.json   ← فقط دادهٔ خودِ همان کاربر (و فرزندانش)
   ═══════════════════════════════════════════════════════════════════ */
const CORE_COLLECTIONS = ['schools', 'school_years', 'classes', 'subjects', 'lookups', 'schedule', 'announcements', 'bells'];
const PERSON_COLLECTIONS = ['attendance', 'grades', 'leaves', 'internships', 'discipline', 'notes', 'staff_attendance'];

function phoneKey(u) {
  return util.normDigits(u && u.phone);
}

/* نام کاربریِ ورود: شمارهٔ همراه، و اگر نداشت کد ملی — همان قاعده‌ای که
   در auth.credentialsFor هست، تا ولیِ بی‌شماره هم روی گوشی وارد شود. */
function loginKey(u) {
  const phone = phoneKey(u);
  if (phone.length >= 10) return phone;
  const nid = util.normDigits(u && u.national_id);
  return nid.length === 10 ? nid : '';
}

/* ردیف ۵۷: فیلد رازگونه حذف می‌شود — password_enc (رمز پلمپ‌شده) هم،
   نه فقط هش‌ها. فهرست از policy می‌آید تا همهٔ مسیرها یکی باشند.
   مرحلهٔ دوم (P0): بستهٔ person فقط دادهٔ خودِ کاربر (me) و فرزندانش
   را دارد؛ me از همان allowlist می‌گذرد — هویتی‌ها فقط برای خودش
   (keepIdentity) می‌مانند و children فقط شناسه/نام/کلاس دارد. */
function safeRow(row) {
  const out = Object.assign({}, row);
  for (const k of Object.keys(out)) {
    if (policy.isSecretField(k)) delete out[k];
  }
  return out;
}
/* me (ردیف خود کاربر) — allowlist + هویتی‌های خودش؛ یعنی ردیف users
   برای شخص خودش، بدون هیچ فیلد رازگونه. */
function meRow(row) {
  return policy.scrubUser(row, { keepIdentity: true });
}

function directory(store) {
  return (store.all('users') || []).map(u => ({
    id: u.id, name: u.name, role: u.role, class_id: u.class_id || null,
    phone: u.role === 'manager' ? u.phone || '' : '', active: u.active !== false,
  }));
}

async function publishAuth(store) {
  bindHashStore(store);
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', count: 0 };
  let count = 0;
  for (const u of (store.all('users') || [])) {
    const login = loginKey(u);
    if (!login || !u.phone_hash) continue;
    const stable = JSON.stringify({
      v: 1, login, phone: phoneKey(u), verifier: u.phone_hash,
      user: { id: u.id, name: u.name, role: u.role, class_id: u.class_id || null, phone: phoneKey(u), active: u.active !== false },
    });
    const body = JSON.stringify(Object.assign(JSON.parse(stable), { at: new Date().toISOString() }));
    try {
      if (await putIfChanged(cfg, keyOf(cfg, 'auth/' + login + '.json'), body, stable)) count++;
    } catch (e) {
      writeMeta(store, { last_error: 'auth: ' + String(e.message || e).slice(0, 120) });
      break;
    }
  }
  return { ok: true, count };
}

function personData(store, user) {
  const ids = new Set([Number(user.id)]);
  if (user.role === 'parent') {
    for (const l of (store.all('parent_links') || [])) {
      if (Number(l.parent_id) === Number(user.id)) ids.add(Number(l.student_id));
    }
  }
  const out = { v: 1, user_id: user.id, role: user.role, at: new Date().toISOString(), collections: {} };
  for (const c of PERSON_COLLECTIONS) {
    let rows = [];
    try { rows = store.all(c) || []; } catch (e) { rows = []; }
    out.collections[c] = rows
      .filter(r => ids.has(Number(r.student_id)) || (c === 'staff_attendance' && ids.has(Number(r.user_id))))
      .map(safeRow);
  }
  /* کاربر فقط خودش را در فهرست می‌بیند (بدون دادهٔ دیگران) */
  out.me = meRow(store.get('users', user.id) || {});
  if (user.role === 'parent') {
    out.children = [];
    for (const sid of ids) {
      if (Number(sid) === Number(user.id)) continue;
      const st = store.get('users', Number(sid));
      if (st) out.children.push({ id: st.id, name: st.name, class_id: st.class_id || null, role: st.role });
    }
  }
  return out;
}

/* همان بستهٔ سراسری که گوشی می‌بیند — برای سرو کردن مستقیم از سرور */
function corePayload(store) {
  const core = { v: 1, school: (store.all('schools') || [])[0] || null, collections: {}, directory: directory(store) };
  for (const c of CORE_COLLECTIONS) {
    try { core.collections[c] = (store.all(c) || []).map(safeRow); } catch (e) { core.collections[c] = []; }
  }
  core.at = new Date().toISOString();
  return core;
}

async function publishData(store) {
  bindHashStore(store);
  const cfg = await cloud(store);
  if (!cfg) return { ok: false, error: 'no_cloud', count: 0 };
  const core = corePayload(store);
  delete core.at;
  let count = 0;
  try {
    /* «at» هر ثانیه عوض می‌شود؛ برای مقایسه حذفش می‌کنیم تا هر ثانیه ننویسیم */
    const stableCore = JSON.stringify(Object.assign({}, core, { directory: core.directory }));
    core.at = new Date().toISOString();
    if (await putIfChanged(cfg, keyOf(cfg, 'data/core.json'), JSON.stringify(core), stableCore)) count++;
  } catch (e) {
    writeMeta(store, { last_error: 'data: ' + String(e.message || e).slice(0, 120) });
    return { ok: false, error: 'publish_failed', detail: String(e.message || e), count };
  }
  for (const u of (store.all('users') || [])) {
    if (u.active === false) continue;
    if (!policy.USER_ROLES.includes(u.role)) continue;
    try {
      const pd = personData(store, u);
      const stablePerson = JSON.stringify(Object.assign({}, pd, { at: undefined }));
      if (await putIfChanged(cfg, keyOf(cfg, 'data/person/' + u.id + '.json'), JSON.stringify(pd), stablePerson)) count++;
    } catch (e) { break; }
  }
  writeMeta(store, { last_data: new Date().toISOString() });
  return { ok: true, count };
}

async function publishAll(store) {
  /* پایلوت: انتشار دادهٔ تجمیعی (core/person) هم فقط با اجارهٔ نویسندهٔ یکتا. */
  const cfg = await cloud(store);
  if (!cfg) return { auth: { ok: false, error: 'no_cloud', count: 0 }, data: { ok: false, error: 'no_cloud', count: 0 } };
  const lease = await leader.acquire(store, cfg);
  if (!lease.ok) {
    const fail = { ok: false, error: 'not_leader', reason: lease.reason, count: 0 };
    return { auth: fail, data: Object.assign({}, fail) };
  }
  const unfenced = lease.unfenced === true;
  try {
    const a = await publishAuth(store);
    const d = await publishData(store);
    if (unfenced) { a.unfenced = true; d.unfenced = true; }
    return { auth: a, data: d };
  } finally {
    /* بدون رهاسازی صریح — اقتصاد ردیف ۱۹۸ (توضیح در drain). */
  }
}

module.exports = {
  submit, verifyEnvelope, buildEnvelope, acceptEnvelope, serverTenant, signKey, ignoredClaims,
  corePayload, directory,
  publish, mirror, drain, pushSnapshot, readSnapshot, state, start, stop, putIfChanged, forgetPutHashes, flushHashes,
  publishAuth, publishData, publishAll, personData, meRow, CORE_COLLECTIONS, PERSON_COLLECTIONS,
  SERVER_ROLES, summary, PENDING, DONE, STATE, loginKey, MAX_ENVELOPE_BYTES, chunkItems,
};
