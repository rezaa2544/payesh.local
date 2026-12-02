'use strict';
/* ═══════════════════════════════════════════════════════════════════
   گزارش لبه (ردیف شبیه‌سازی ۳۰ مدرسه، حکم مالک ۱۴۰۵-۰۹-۱۱) — کارنامه روی لبهٔ Cloudflare
   ───────────────────────────────────────────────────────────────────
   مشکل: در روز کارنامه، pull هر دستگاه ~۴۵۰ ردیف تغییر می‌گیرد؛ روی خط آپلود ضعیف
   مدرسه این یعنی صف چندده‌دقیقه‌ای برای والدین بیرون مدرسه.
   طرح: کارنامهٔ هر دانش‌آموز یک‌بار ساخته می‌شود، gzip + AES-256-GCM (کلید مشتق‌شدهٔ
   هر دانش‌آموز/هر دوره) و به‌صورت فایل استاتیک روی Cloudflare Pages منتشر می‌شود.
   والد/دانش‌آموز فایل را از لبهٔ CF می‌گیرد (نه از خط مدرسه)؛ فقط یک ردیف اشاره‌گر
   کوچک (url + کلید + هش) در مجموعهٔ «report_edge» می‌ماند که بیرون از DEFAULT_COLLECTIONS
   است ⇒ همگام‌سازی فعلی هیچ کلاینتی را نمی‌شکند؛ کلاینت آینده با collections=report_edge
   یا GET /api/reports/mine آن را می‌خواند.
   رازها فقط از محیط/فایل محدودشده: PAYESH_REPORTS_CF_TOKEN_FILE ، PAYESH_REPORTS_CF_ACCOUNT ،
   PAYESH_REPORTS_PROJECT (پیش‌فرض payesh-reports). کلید اصلی در <dataDir>/report-edge-key.json (0600).
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const KEY_FILE = 'report-edge-key.json';
const WWW_DIR = 'report-edge-www';           /* حافظهٔ محلی همهٔ فایل‌های منتشرشده (اسنپ‌شات Pages) */
const COLL = 'report_edge';
const REPORT_COLL = ['grades', 'exams', 'attendance'];   /* آنچه در بستهٔ کارنامه می‌آید */

function hkdfKey(master, info) {
  return Buffer.from(crypto.hkdfSync('sha256', master, Buffer.from('payesh-report-edge'), Buffer.from(info), 32));
}
function loadOrCreateMaster(dataDir) {
  const file = path.join(dataDir, KEY_FILE);
  try { return Buffer.from(JSON.parse(fs.readFileSync(file, 'utf8')).key, 'base64'); } catch (e) {}
  const key = crypto.randomBytes(32);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ key: key.toString('base64'), created_at: new Date().toISOString() }), { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch (e) {}
  return key;
}
function encryptBundle(plainBuf, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plainBuf), c.final()]);
  return Buffer.from(JSON.stringify({ v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }), 'utf8');
}
function decryptBundle(buf, key) {   /* برای آزمون/ابزار مدیریت */
  const e = JSON.parse(buf.toString('utf8'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(e.iv, 'base64'));
  d.setAuthTag(Buffer.from(e.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(e.data, 'base64')), d.final()]);
}
function cfConfig(env) {
  const e = env || process.env;
  const tokenFile = String(e.PAYESH_REPORTS_CF_TOKEN_FILE || '').trim();
  const account = String(e.PAYESH_REPORTS_CF_ACCOUNT || '').trim();
  const project = String(e.PAYESH_REPORTS_PROJECT || 'payesh-reports').trim();
  /* نشانی عمومی کارنامه‌ها: دامنهٔ اختصاصی reports.payeshschool.ir (پروکسی لبهٔ
     payesh-reports-edge به همان پروژهٔ Pages) — pages.dev تضمین دسترسی از ایران
     ندارد (گزارش کلادفلر §۲). با PAYESH_REPORTS_PUBLIC_BASE قابل جایگزینی. */
  const publicBase = String(e.PAYESH_REPORTS_PUBLIC_BASE
    || (project === 'payesh-reports' ? 'https://reports.payeshschool.ir' : `https://${project}.pages.dev`)).replace(/\/+$/, '');
  let token = String(e.PAYESH_REPORTS_CF_TOKEN || '').trim();
  if (!token && tokenFile) { try { token = String(fs.readFileSync(tokenFile, 'utf8')).trim(); } catch (err) {} }
  return { token, account, project, publicBase, enabled: !!(token && account) };
}

/* آپلود مستقیم Pages — همان جریان wrangler:
   ۱) upload-token (JWT)  ۲) check-missing  ۳) assets/upload (JSON base64)  ۴) upsert-hashes  ۵) deployments با manifest
   قرارداد هش دارایی (manifest v2): BLAKE3(base64(محتوا) + پسوند).hex → ۳۲ نویسهٔ اول */
const API = 'https://api.cloudflare.com/client/v4';
const BUCKET_MAX_FILES = 1000;
const BUCKET_MAX_BYTES = 40 * 1024 * 1024;
async function cfJson(res) { const j = await res.json().catch(() => null); if (!res.ok || !j || j.success !== true) throw new Error('pages_' + res.status + ': ' + String(j && JSON.stringify(j.errors || j)).slice(0, 200)); return j.result; }
async function pagesHasher() {
  const { createBLAKE3 } = require('./vendor/blake3.umd.min.js');
  const h = await createBLAKE3();
  return (buf, rel) => h.init().update(buf.toString('base64')).update(path.extname(rel).slice(1)).digest('hex').slice(0, 32);
}
async function publishPages(cfg, filesMap) {
  const hashFn = await pagesHasher();
  const manifest = {};
  const byHash = new Map();
  for (const [rel, buf] of Object.entries(filesMap)) {
    const h = hashFn(buf, rel);
    manifest['/' + rel] = h;
    if (!byHash.has(h)) byHash.set(h, buf);
  }
  const tok = await cfJson(await fetch(`${API}/accounts/${cfg.account}/pages/projects/${cfg.project}/upload-token`, { headers: { Authorization: 'Bearer ' + cfg.token } }));
  const jwt = tok.jwt;
  const hashes = [...byHash.keys()];
  const missing = new Set(await cfJson(await fetch(`${API}/pages/assets/check-missing`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + jwt }, body: JSON.stringify({ hashes }) })));
  /* سطل‌بندی فایل‌های جاافتاده (محدودیت اندازه/تعداد هر درخواست) */
  let bucket = []; let bucketBytes = 0; let uploaded = 0;
  const flush = async () => {
    if (!bucket.length) return;
    await cfJson(await fetch(`${API}/pages/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + jwt }, body: JSON.stringify(bucket) }));
    uploaded += bucket.length; bucket = []; bucketBytes = 0;
  };
  for (const h of missing) {
    const buf = byHash.get(h);
    if (bucket.length >= BUCKET_MAX_FILES || bucketBytes + buf.length > BUCKET_MAX_BYTES) await flush();
    bucket.push({ key: h, value: buf.toString('base64'), metadata: { contentType: 'application/json' }, base64: true });
    bucketBytes += buf.length;
  }
  await flush();
  /* ثبت نهایی هش‌ها برای پروژه — بدون این گام استقرار ساخته می‌شود ولی سرویس فایل ۵۰۰ می‌دهد */
  await cfJson(await fetch(`${API}/pages/assets/upsert-hashes`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + jwt }, body: JSON.stringify({ hashes }) }));
  /* شاخهٔ production پروژه را بگیر — ارسال branch اشتباع ⇒ استقرار preview می‌شود و alias به‌روز نمی‌ماند */
  let prodBranch = 'main';
  try {
    const proj = await cfJson(await fetch(`${API}/accounts/${cfg.account}/pages/projects/${cfg.project}`, { headers: { Authorization: 'Bearer ' + cfg.token } }));
    if (proj && proj.production_branch) prodBranch = proj.production_branch;
  } catch (err) {}
  const form = new FormData();
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', prodBranch);
  const dep = await cfJson(await fetch(`${API}/accounts/${cfg.account}/pages/projects/${cfg.project}/deployments`, { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.token }, body: form }));
  dep.uploaded = uploaded; dep.skipped = hashes.length - missing.size;
  return dep;
}

/* ساخت و انتشار: day برچسب دوره/ترم است؛ فقط دانش‌آموزان فعال */
async function publish(store, dataDir, { day, log } = {}) {
  const logger = log || ((m) => console.log('[report-edge] ' + m));
  const cfg = cfConfig();
  if (!cfg.enabled) return { ok: false, error: 'not_configured' };
  const master = loadOrCreateMaster(dataDir);
  const tag = String(day || new Date().toLocaleDateString('fa-IR')).slice(0, 40);
  const slug = /^[A-Za-z0-9_-]+$/.test(tag) ? tag : 'd' + crypto.createHash('sha256').update(tag).digest('hex').slice(0, 10); /* مسیر Pages فقط ASCII؛ هش فقط شناسهٔ مسیر است */
  const www = path.join(dataDir, WWW_DIR);
  fs.mkdirSync(path.join(www, slug), { recursive: true });
  const students = store.all('users').filter(u => u.role === 'student' && u.active !== false && u.active !== 0);
  const links = store.all('parent_links') || [];
  const filesMap = {};
  const rows = [];
  for (const st of students) {
    const pack = {};
    pack.exams = store.all('exams') || [];   /* آزمون‌ها مشترک‌اند (student_id ندارند) */
    for (const c of ['grades', 'attendance']) pack[c] = (store.all(c) || []).filter(r => Number(r.student_id || r.user_id) === Number(st.id));
    const plain = zlib.gzipSync(Buffer.from(JSON.stringify({ kind: 'payesh-report', student_id: st.id, day: tag, at: new Date().toISOString(), pack }), 'utf8'), { level: 9 });
    const key = hkdfKey(master, `student:${st.id}:${tag}`);
    const enc = encryptBundle(plain, key);
    const fname = `${slug}/s${st.id}-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}.json`;
    fs.writeFileSync(path.join(www, fname), enc);
    filesMap[fname] = enc;
    rows.push({ student_id: st.id, day: tag, url: `${cfg.publicBase}/${fname}`, key: key.toString('base64'), sha256: crypto.createHash('sha256').update(enc).digest('hex'), bytes: enc.length });
  }
  /* همهٔ فایل‌های دوره‌های قبل هم در استقرار باید باشند (Pages اسنپ‌شات کامل می‌خواهد) */
  const walk = (dir, base) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, base);
      else { const rel = path.relative(www, full).split(path.sep).join('/'); if (!filesMap[rel]) filesMap[rel] = fs.readFileSync(full); }
    }
  };
  walk(www, www);
  const dep = await publishPages(cfg, filesMap);
  /* ردیف‌های اشاره‌گر (خارج از pull پیش‌فرض) */
  for (const r of rows) {
    const old = store.all(COLL).find(x => x.student_id === r.student_id && x.day === r.day);
    if (old) store.update(COLL, old.id, r); else store.insert(COLL, r);
  }
  logger(`منتشر شد: ${rows.length} بسته (${Object.keys(filesMap).length} فایل) → ${cfg.publicBase} استقرار ${dep && dep.id}`);
  return { ok: true, count: rows.length, deployment: dep && dep.id, day: tag };
}

/* اشاره‌گرهای مربوط به خودِ کاربر (دانش‌آموز: خودش؛ ولی: فرزندانش؛ مدیر: همه) */
function mine(store, actor) {
  const all = store.all(COLL) || [];
  if (actor.role === 'manager') return all;
  if (actor.role === 'student') return all.filter(r => Number(r.student_id) === Number(actor.user.id));
  const kids = (store.all('parent_links') || []).filter(l => Number(l.parent_id) === Number(actor.user.id)).map(l => Number(l.student_id));
  return all.filter(r => kids.includes(Number(r.student_id)));
}

module.exports = { publish, mine, cfConfig, loadOrCreateMaster, hkdfKey, encryptBundle, decryptBundle, COLL, WWW_DIR };
