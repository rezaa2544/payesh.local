'use strict';
/* ═══════════════════════════════════════════════════════════════════
   بکاپ برون‌مرزی (Off-site Replica) — ردیف ۲۱۴

   پاسخ به خلأ معماری: «اگر سیستم مدرسه خاموش یا نابود شود چه؟»
   آینهٔ محلی (mirror/daily) روی خودِ همان دیسک مدرسه است؛ از دست رفتن
   آن دیسک = از دست رفتن همه‌چیز. این ماژول همان فایل پشتیبانِ امضاشده
   را با یک کلیدِ جدا و مستقل از کلید امضای نصب («کلید رپلیکا») با
   AES‑256‑GCM رمز می‌کند و بی‌درخواستِ کاربر، فقط به یک مقصد برون‌مرزی
   می‌فرستد (پیش‌فرض: همان صندوقچهٔ آروانِ مالک).

   خواص:
     • فقط خروجی (outbound) — هیچ درگاهی باز نمی‌شود، چیزی روی مدرسه
       از بیرون قابل دیدن نیست.
     • رمزنگاری انتهابه‌انتها میان سرور مدرسه و ظرف برون‌مرزی:
       هرکس فایل را ببیند فقط متن رمزشده می‌بیند. اصالت با AEAD
       (GCM tag) تشخیص داده می‌شود؛ بدون کلید رپلیکا هیچ تغییری
       پنهان نمی‌شود.
     • کلید رپلیکا هرگز آپلود نمی‌شود؛ نهایتاً مدیر می‌تواند آن را
       یک‌بار با /api/admin/replica/key بردارد و در جای امنی نگه دارد
       (برای روزِ «ساختمان مدرسه سوخت»).
     • غیرفعال تا وقتی تنظیم نشده باشد (PAYESH_REPLICA_*)؛ هیچ چیزی
       بدون تصمیم مالک از مدرسه بیرون نمی‌رود.

   بازیابی (روز تمرین یا روز فاجعه):
     POST /api/admin/restore-replica  { replace?: bool }
       ۱) از وضعیت فعلی نسخهٔ ایمنی می‌گیرد
       ۲) latest.json را از مقصد برمی‌دارد
       ۳) با کلید رپلیکا بازگشایی می‌کند و یکپارچگی SHA‑256 را می‌سنجد
       ۴) فایل بازگشایی‌شده را با کلید همین نصب دوباره امضا می‌کند
          (اصالت همین حالا با AEAD ثابت شده؛ امضای داخلی فقط برای
           قرارداد داخلیِ restore است)
       ۵) همان مسیر restore موجود (mirror.restore) اجرا می‌شود
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const s3 = require(path.join(__dirname, '..', 'client', 'lib', 's3mini.js'));

const KIND = 'payesh-replica';
const KEY_FILE = 'replica-key.json';
const MAX_PLAIN = 64 * 1024 * 1024; /* همان سقف restore موجود */

const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');

/* ── کلید رپلیکا: فقط کلید ذخیره‌شده قابل استفاده است؛ هر خطا fail-closed ── */
function syncDirectory(dir) {
  // libuv opens a Windows directory with backup semantics; FlushFileBuffers
  // requires a write-capable handle. Other platforms require a read handle.
  // Any unsupported operation or access failure remains fail-closed.
  const fd = fs.openSync(dir, process.platform === 'win32' ? 'r+' : 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function readReplicaKey(dataDir) {
  const file = path.join(dataDir, KEY_FILE);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const encoded = j && typeof j.key === 'string' ? j.key : '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('invalid_replica_key');
  return { key, file, created_at: j.created_at || null, fingerprint: sha256hex(key).slice(0, 16) };
}
function loadOrCreateReplicaKey(dataDir) {
  const file = path.join(dataDir, KEY_FILE);
  function readKey() {
    const saved = readReplicaKey(dataDir);
    // Recheck both entries on every read, including after a failed sync.
    // The parent must already exist; this code does not create ancestor chains.
    syncDirectory(dataDir);
    syncDirectory(path.dirname(path.resolve(dataDir)));
    return saved;
  }
  try { return readKey(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  try { fs.mkdirSync(dataDir); }
  catch (e) { if (e.code !== 'EEXIST' || !fs.statSync(dataDir).isDirectory()) throw e; }
  const rec = { v: 1, key: crypto.randomBytes(32).toString('base64'), created_at: new Date().toISOString() };
  const temp = path.join(dataDir, '.replica-key-' + crypto.randomBytes(16).toString('hex') + '.tmp');
  let fd;
  let created = false;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    created = true;
    fs.writeFileSync(fd, JSON.stringify(rec));
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    // Publishing a completed file by hard link is atomic and never replaces a
    // key created by another process. Unsupported filesystems fail closed.
    try { fs.linkSync(temp, file); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    return readKey();
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (e) { /* cleanup */ }
    if (created) try { fs.unlinkSync(temp); } catch (e) { /* cleanup */ }
  }
}

function keyFingerprint(dataDir) {
  try { return readReplicaKey(dataDir).fingerprint; } catch (e) { return null; }
}

/* ── رمزگذاری/بازگشایی پاکت ── */
function encryptEnvelope(plainBuf, key, meta) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plainBuf), c.final()]);
  const tag = c.getAuthTag();
  return Buffer.from(JSON.stringify({
    v: 1, kind: KIND, alg: 'aes-256-gcm',
    instance: String(meta.instance || '').slice(0, 40),
    day: String(meta.day || '').slice(0, 10),
    at: new Date().toISOString(),
    sha256: sha256hex(plainBuf), bytes: plainBuf.length,
    iv: iv.toString('base64'), tag: tag.toString('base64'), data: data.toString('base64'),
  }), 'utf8');
}

function decryptEnvelope(envelopeBuf, key) {
  let env;
  try { env = JSON.parse(envelopeBuf.toString('utf8')); } catch (e) { throw new Error('bad_envelope_json'); }
  if (!env || env.v !== 1 || env.kind !== KIND || env.alg !== 'aes-256-gcm') throw new Error('bad_envelope');
  const iv = Buffer.from(String(env.iv || ''), 'base64');
  const tag = Buffer.from(String(env.tag || ''), 'base64');
  const data = Buffer.from(String(env.data || ''), 'base64');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('bad_envelope_parts');
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  let plain;
  try { plain = Buffer.concat([d.update(data), d.final()]); } catch (e) { throw new Error('decrypt_failed'); }
  if (env.sha256 && sha256hex(plain) !== env.sha256) throw new Error('hash_mismatch');
  return { plain, env };
}

/* ── پیکربندی از محیط؛ هیچ کلیدی در کد یا بانک داده نیست ── */
function replicaConfig(env) {
  const e = env || process.env;
  const endpoint = String(e.PAYESH_REPLICA_ENDPOINT || 'https://s3.us-east-005.backblazeb2.com').trim().replace(/\/+$/, '');
  const bucket = String(e.PAYESH_REPLICA_BUCKET || '').trim();
  const accessKey = String(e.PAYESH_REPLICA_ACCESS_KEY || '').trim();
  const secret = String(e.PAYESH_REPLICA_SECRET || '').trim();
  const region = String(e.PAYESH_REPLICA_REGION || 'us-east-005').trim();
  const prefix = String(e.PAYESH_REPLICA_PREFIX || 'payesh/replica/').replace(/^\/+/, '').replace(/\/?$/, '/');
  const missing = [];
  if (!bucket) missing.push('PAYESH_REPLICA_BUCKET');
  if (!accessKey) missing.push('PAYESH_REPLICA_ACCESS_KEY');
  if (!secret) missing.push('PAYESH_REPLICA_SECRET');
  const enabled = missing.length === 0 && /^https?:\/\//i.test(endpoint);
  return { endpoint, bucket, accessKey, secret, region, prefix, pathStyle: true, enabled, missing };
}

function instancePrefix(cfg, instance) {
  const id = String(instance || 'unknown').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'unknown';
  return (cfg.prefix || 'payesh/replica/') + id + '/';
}

function newestDaily(dailyDir) {
  let files = [];
  try {
    files = fs.readdirSync(dailyDir).filter(f => /^payesh-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  } catch (e) { return null; }
  if (!files.length) return null;
  const file = files[files.length - 1];
  return { file, day: file.slice(7, 17), full: path.join(dailyDir, file) };
}

/* ── فشار: جدیدترین پشتیبان روزانه → مقصد برون‌مرزی ── */
async function pushLatest(opts) {
  const { store, dataDir, dailyDir, instance, log, force } = opts || {};
  const logger = log || ((lvl, msg) => {
    try { (lvl === 'error' ? console.error : console.log)('[replica] ' + msg); } catch (e) {}
  });
  const cfg = replicaConfig();
  if (!cfg.enabled) return { ok: false, skipped: 'not_configured', missing: cfg.missing };
  const found = newestDaily(dailyDir);
  if (!found) return { ok: false, skipped: 'no_daily_backup' };
  let plain;
  try {
    const st = fs.statSync(found.full);
    if (st.size <= 0 || st.size > MAX_PLAIN) return { ok: false, error: 'backup_size_out_of_range' };
    plain = fs.readFileSync(found.full);
  } catch (e) { return { ok: false, error: 'read_failed' }; }
  const hash = sha256hex(plain);
  const metaKey = 'replica_status';
  let prev = null;
  try { prev = store.getMeta(metaKey, null); } catch (e) { /* remote verification remains mandatory */ }
  let keyPack;
  try { keyPack = loadOrCreateReplicaKey(dataDir); } catch (e) { return { ok: false, error: 'key_failed' }; }
  if (prev && prev.fingerprint && prev.fingerprint !== keyPack.fingerprint) return { ok: false, error: 'key_mismatch' };
  if (!force && prev && prev.ok && prev.hash === hash && prev.fingerprint === keyPack.fingerprint) {
    return { ok: true, skipped: 'unchanged', hash, bytes: plain.length };
  }
  const prefix = instancePrefix(cfg, instance);
  const envelope = encryptEnvelope(plain, keyPack.key, { instance, day: found.day });
  const scfg = { endpoint: cfg.endpoint, region: cfg.region, bucket: cfg.bucket, pathStyle: true, accessKey: cfg.accessKey, secret: cfg.secret };
  let school = null;
  try { school = (store.get('schools', 1) || {}).name || null; } catch (e) {}
  const manifest = Buffer.from(JSON.stringify({
    kind: 'payesh-replica-manifest', v: 1, at: new Date().toISOString(),
    instance: String(instance || ''), school, file: found.file, day: found.day,
    sha256: hash, bytes: plain.length, envelope_bytes: envelope.length,
  }), 'utf8');
  try {
    // Authenticate the current backup before replacing it. A missing or replaced
    // local key must never destroy the only recoverable remote copy. The
    // conditional write closes the race between verification and replacement.
    async function authenticatedHeaders(key) {
      let previous = null;
      try { previous = await s3.call(scfg, { method: 'GET', key }); }
      catch (e) {
        if (!(e.status === 404 && /<Code>\s*NoSuchKey\s*<\/Code>/i.test(String(e.detail || '')))) throw e;
      }
      if (!previous) return { 'if-none-match': '*' };
      try { decryptEnvelope(Buffer.from(previous.text, 'utf8'), keyPack.key); }
      catch (e) { const err = new Error('remote_key_mismatch'); err.safeCode = 'remote_key_mismatch'; throw err; }
      if (!previous.etag) { const err = new Error('remote_etag_missing'); err.safeCode = 'remote_etag_missing'; throw err; }
      return { 'if-match': previous.etag };
    }
    const latestKey = prefix + 'latest.json';
    const dailyKey = prefix + 'daily/' + found.file;
    // Check both before mutating either object. Each conditional write also
    // rejects changes between authentication and publication.
    const headers = await authenticatedHeaders(latestKey);
    const dailyHeaders = await authenticatedHeaders(dailyKey);
    await s3.call(scfg, { method: 'PUT', key: dailyKey, body: envelope.toString('utf8'), headers: dailyHeaders });
    await s3.call(scfg, { method: 'PUT', key: latestKey, body: envelope.toString('utf8'), headers });
    await s3.put(scfg, prefix + 'manifest.json', manifest.toString('utf8'));
  } catch (e) {
    const err = String((e && (e.detail || e.message)) || e).slice(0, 300);
    try { store.setMeta(metaKey, { at: new Date().toISOString(), ok: false, error: err, hash }); } catch (e2) {}
    logger('error', 'push failed: ' + err);
    return { ok: false, error: err };
  }
  const status = { at: new Date().toISOString(), ok: true, error: null, hash, bytes: plain.length, last_file: found.file, day: found.day, fingerprint: keyPack.fingerprint, prefix };
  try { store.setMeta(metaKey, status); } catch (e) {}
  logger('info', `pushed ${found.file} (${plain.length}B) → ${prefix}`);
  return { ok: true, hash, bytes: plain.length, file: found.file, day: found.day, prefix, fingerprint: keyPack.fingerprint };
}

/* ── دانلود + بازگشایی (روز تمرین یا فاجعه) ── */
async function downloadLatest(opts) {
  const { dataDir, instance } = opts || {};
  const cfg = replicaConfig();
  if (!cfg.enabled) return { ok: false, error: 'not_configured', missing: cfg.missing };
  let keyPack;
  // Restore is read-only: never generate a new key or require directory sync.
  // This also permits recovery on systems that cannot durably publish a key.
  try { keyPack = readReplicaKey(dataDir); } catch (e) { return { ok: false, error: 'key_failed' }; }
  const prefix = instancePrefix(cfg, instance);
  const scfg = { endpoint: cfg.endpoint, region: cfg.region, bucket: cfg.bucket, pathStyle: true, accessKey: cfg.accessKey, secret: cfg.secret };
  let envelopeText;
  try { envelopeText = await s3.get(scfg, prefix + 'latest.json'); }
  catch (e) { return { ok: false, error: 'download_failed: ' + String((e && (e.detail || e.message)) || e).slice(0, 200) }; }
  let out;
  try { out = decryptEnvelope(Buffer.from(String(envelopeText), 'utf8'), keyPack.key); }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  return { ok: true, buffer: out.plain, env: out.env, instance, day: out.env.day };
}

function exportKey(dataDir) {
  const keyPack = readReplicaKey(dataDir);
  return { v: 1, key: keyPack.key.toString('base64'), created_at: keyPack.created_at, fingerprint: keyPack.fingerprint };
}

module.exports = {
  KIND, KEY_FILE,
  sha256hex,
  loadOrCreateReplicaKey, keyFingerprint,
  encryptEnvelope, decryptEnvelope,
  replicaConfig, instancePrefix, newestDaily,
  pushLatest, downloadLatest, exportKey,
  setFetch: (fn) => s3.setFetch(fn),
};

