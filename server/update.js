'use strict';
/* ═══════════════════════════════════════════════════════════════════
   به‌روزرسانی درجا (In-place update)
   ───────────────────────────────────────────────────────────────────
   مشکل قدیمی: برای هر تغییر باید کل بسته دوباره دانلود می‌شد.
   حالا خود برنامه، نسخهٔ منتشرشده را می‌بیند و فقط فایل‌های
   تغییرکرده را می‌گیرد:
      ۱) مانیفست دور (releases/manifest.json) خوانده می‌شود
      ۲) با مانیفست نصب‌شده روی همین سیستم مقایسه می‌شود (هش sha256)
      ۳) فقط فایل‌های متفاوت دانلود و «ابتدا در پوشهٔ موقت» ذخیره می‌شوند
      ۴) هش همه بررسی می‌شود؛ اگر یکی ناجور بود هیچ‌چیز اعمال نمی‌شود
      ۵) نسخهٔ قبلی در data/backups/update-<ver>/ نگه داشته می‌شود (بازگشت)
      ۶) فایل‌ها جای‌گذاری می‌شوند؛ اگر کد سرور عوض شده باشد راه‌اندازی مجدد
   هیچ داده‌ای (data/) لمس نمی‌شود؛ فقط کد برنامه.
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');
const { nowISO } = require('./util');

const REPO = 'rezaa2544/payesh.local';

/* چند آینه: اگر یکی در دسترس نبود بعدی امتحان می‌شود.
   مدیر می‌تواند از پنل، آینهٔ خودش را بگذارد (مثلاً Worker ابری خودش). */
const DEFAULT_BASES = [
  `https://raw.githubusercontent.com/${REPO}/main/`,
  `https://cdn.jsdelivr.net/gh/${REPO}@main/`,
  `https://fastly.jsdelivr.net/gh/${REPO}@main/`,
];

const CHECK_TTL = 10 * 60_000;      /* نتیجهٔ بررسی ۱۰ دقیقه معتبر است */
const FAIL_TTL = 60_000;            /* خطای شبکه را هم بیش از این تکرار نکن */
const MAX_FILE = 4 * 1024 * 1024;   /* هیچ فایل تک‌فایلی از این بزرگ‌تر نیست */
const DOWNLOAD_CONCURRENCY = 4;

/* مسیرهایی که اجازهٔ نوشتن دارند — هر چیز دیگری رد می‌شود */
const ALLOWED_PREFIX = ['client/', 'server/', 'docs/'];
const ALLOWED_FILE = ['package.json', 'start.bat', 'start.sh', 'README.md'];

function appRoot() {
  return process.env.PAYESH_APP_ROOT || path.resolve(__dirname, '..');
}
function releasesDir() { return path.join(appRoot(), 'releases'); }
function dataDir() { return process.env.PAYESH_DATA || path.join(appRoot(), 'data'); }
/* جای نوشتنی برای فایل‌های رابط، وقتی پوشهٔ نصب محافظت‌شده است */
function overlayDir() { return path.join(dataDir(), 'app'); }
function canWrite(target) {
  try { fs.accessSync(target, fs.constants.W_OK); return true; } catch (e) { return false; }
}
function updatesDir() { return path.join(dataDir(), 'updates'); }
function backupsDir() { return path.join(dataDir(), 'backups'); }

/* ── مانیفست نصب‌شده (روی دیسک) ────────────────────────────────────── */
function localManifest() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(releasesDir(), 'manifest.json'), 'utf8'));
    if (!Array.isArray(j.files)) j.files = [];
    return j;
  } catch (e) {
    return { version: '0.0.0', built_at: null, files: [] };
  }
}
function manifestFingerprint(manifest) {
  return crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
}

/* ── آینه‌ها ───────────────────────────────────────────────────────── */
function bases(store) {
  const custom = String(process.env.PAYESH_UPDATE_BASE || (store && cfg.getMeta(store, 'update_base')) || '').trim();
  const list = custom ? [custom] : DEFAULT_BASES.slice();
  return list.map(b => b.replace(/\/+$/, '') + '/');
}
function sourceLabel(store) {
  const custom = String(process.env.PAYESH_UPDATE_BASE || (store && cfg.getMeta(store, 'update_base')) || '').trim();
  return custom ? 'دستی' : 'پیش‌فرض';
}

/* خواندن امن تنظیم از دیتابیس: اگر store بسته شده باشد (پس از close()
   یا در پنجرهٔ راه‌اندازی مجدد) نباید استثنا پرتاب کند و تایمر را بیندازد. */
function safeMeta(store, key) {
  try { return store ? cfg.getMeta(store, key) : null; } catch (e) { return null; }
}

/* پیش‌فرض = پروفایل ایمن (تولید/پایلوت): بررسی خودکار **خاموش** است مگر اینکه
   صریح روشن شده باشد. dev می‌تواند با `PAYESH_UPDATE_AUTO=1` یا `update_auto=true`
   (پنل مدیر) آن را فعال کند — یعنی همیشه opt-in صریح، نه یک فرض پنهان. */
function autoCheckEnabled(store) {
  const env = String(process.env.PAYESH_UPDATE_AUTO || '').trim();
  if (env === '1') return true;
  if (env === '0') return false;
  return safeMeta(store, 'update_auto') === true;
}
/* پیش‌فرض = تأیید دستی: نصب بدون پرسش هرگز پیش‌فرض نیست، چون هر نصب
   می‌تواند سرور مدرسه را بی‌هشدار راه‌اندازی مجدد کند. */
function autoApplyEnabled(store) {
  const env = String(process.env.PAYESH_UPDATE_AUTO_APPLY || '').trim();
  if (env === '1') return true;
  if (env === '0') return false;
  return safeMeta(store, 'update_auto_apply') === true;
}

/* ── شبکه ─────────────────────────────────────────────────────────── */
async function get(url, { timeoutMs = 10_000, binary = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { 'user-agent': 'payesh-local-updater' },
    });
    if (!res.ok) { const e = new Error('http_' + res.status); e.status = res.status; throw e; }
    if (binary) return Buffer.from(await res.arrayBuffer());
    return await res.text();
  } finally { clearTimeout(timer); }
}

function errText(e) {
  if (!e) return 'unknown';
  if (e.name === 'AbortError') return 'timeout';
  if (e.status) return 'HTTP ' + e.status;
  return String(e.message || e);
}

/* ── خواندن مانیفست دور (با کش) ───────────────────────────────────── */
let cache = { at: 0, value: null, ttl: 0 };

async function remoteManifest(store, { force = false } = {}) {
  const now = Date.now();
  if (!force && cache.value !== undefined && now - cache.at < (cache.ttl || CHECK_TTL)) {
    return Object.assign({}, cache.value, { cached: true });
  }
  const errors = [];
  for (const base of bases(store)) {
    const url = base + 'releases/manifest.json' + (force ? '?t=' + now : '');
    try {
      const txt = await get(url, { timeoutMs: 9000 });
      const j = JSON.parse(txt);
      if (!j || typeof j.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(j.version) || !Array.isArray(j.files)) { errors.push(base + ' → مانیفست نامعتبر'); continue; }
      const value = { ok: true, base, manifest: j, errors, fetched_at: nowISO() };
      cache = { at: now, value, ttl: CHECK_TTL };
      return Object.assign({}, value, { cached: false });
    } catch (e) {
      errors.push(base.replace(/^https?:\/\//, '').split('/')[0] + ' → ' + errText(e));
    }
  }
  const value = { ok: false, base: null, manifest: null, errors, fetched_at: nowISO() };
  cache = { at: now, value, ttl: FAIL_TTL };     /* خطا را کوتاه نگه دار */
  return Object.assign({}, value, { cached: false });
}

/* ── مسیر امن ─────────────────────────────────────────────────────── */
function isUpdatable(p) {
  const rel = String(p || '').replace(/\\/g, '/');
  if (!rel || rel.includes('..') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) return false;
  if (!/^[A-Za-z0-9._\-\/]+$/.test(rel)) return false;
  // The installed API-only service must not download or restore the browser UI.
  // client/lib contains shared modules required by the server (e.g. s3mini.js).
  if (process.env.PAYESH_HEADLESS === '1' && rel.startsWith('client/') && !/^client\/lib\/[A-Za-z0-9._-]+\.js$/.test(rel)) return false;
  if (ALLOWED_FILE.includes(rel)) return true;
  return ALLOWED_PREFIX.some(pre => rel.startsWith(pre) && rel.length > pre.length);
}
function isServerPath(p) {
  const rel = String(p || '');
  return rel.startsWith('server/') || (process.env.PAYESH_HEADLESS === '1' && rel.startsWith('client/lib/')) || ALLOWED_FILE.includes(rel);
}
function kindOf(p) {
  const rel = String(p || '');
  if (rel.startsWith('client/')) return process.env.PAYESH_HEADLESS === '1' && rel.startsWith('client/lib/') ? 'server' : 'client';
  if (rel.startsWith('docs/')) return 'docs';
  return 'server';
}
function clientRel(p) { return String(p || '').replace(/^client\//, ''); }

function cmpVersion(a, b) {
  const pa = String(a || '0').split(/[.+-]/).map(Number);
  const pb = String(b || '0').split(/[.+-]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/* ── نقشهٔ به‌روزرسانی ────────────────────────────────────────────── */
async function plan(store, { force = false } = {}) {
  const local = localManifest();
  const rm = await remoteManifest(store, { force });
  if (!rm.ok) {
    return {
      ok: false, available: false, error: 'source_unreachable',
      errors: rm.errors, checked_at: rm.fetched_at,
      local_version: local.version, source: sourceLabel(store),
    };
  }
  const remote = rm.manifest;
  // A newly installed API-only service must not replace its newer files with an
  // older public manifest while CI or a coordinated release is in progress.
  if (process.env.PAYESH_HEADLESS === '1' && cmpVersion(remote.version, local.version) < 0) {
    return { ok: false, available: false, error: 'downgrade_blocked',
      local_version: local.version, remote_version: remote.version, checked_at: rm.fetched_at, source: sourceLabel(store) };
  }
  const localMap = new Map((local.files || []).map(f => [f.path, f.sha256]));
  const remotePaths = new Set((remote.files || []).map(f => f.path));

  const changed = (remote.files || [])
    .filter(f => isUpdatable(f.path) && localMap.get(f.path) !== f.sha256)
    .map(f => ({ path: f.path, sha256: f.sha256, size: Number(f.size) || 0, kind: kindOf(f.path) }));

  const removed = [...localMap.keys()]
    .filter(p => !remotePaths.has(p) && isUpdatable(p));

  const newer = cmpVersion(remote.version, local.version) > 0;
  const available = changed.length > 0 || removed.length > 0 || newer;

  const client = changed.filter(f => f.kind === 'client')
    .map(f => ({ path: clientRel(f.path), sha256: f.sha256, size: f.size }));
  const server = changed.filter(f => f.kind !== 'client');
  const bytes = a => a.reduce((s, f) => s + (f.size || 0), 0);
  const restart = server.length > 0 || removed.some(isServerPath);

  const result = {
    ok: true,
    available,
    _manifest: remote,
    notes: remote.notes || [],
    local_version: local.version,
    base_fingerprint: manifestFingerprint(local),
    remote_version: remote.version,
    built_at: remote.built_at || null,
    changed, removed, client, server,
    counts: { changed: changed.length, client: client.length, server: server.length, removed: removed.length },
    total_size: bytes(changed),
    client_size: bytes(client),
    server_size: bytes(server),
    needs_restart: restart,
    source: rm.base,
    source_kind: sourceLabel(store),
    errors: rm.errors,
    checked_at: nowISO(),
    cached: !!rm.cached,
    _manifest: remote,
  };
  lastPlan = result;
  return result;
}

/* ── وضعیت اجرا (برای نمایش پیشرفت در پنل) ──────────────────────────
   همان چرخهٔ به‌روزرسانیِ نسخهٔ k3-reval:
     idle → checking → available → downloading → ready → installing → done
   «دانلود» و «نصب» دو مرحلهٔ جدا هستند تا کاربر درصد پیشرفت را ببیند و
   اگر خواست، بعداً نصب کند. */
let running = false;
let progress = { state: 'idle', version: null, done: 0, total: 0, bytes: 0, started_at: null, finished_at: null, error: null };
let lastPlan = null;
let staged = null;      /* { plan, stage } — دانلودشده و آمادهٔ نصب */
let releaseInfo = null; /* اطلاعات انتشار گیت‌هاب: صفحه و حجم نصب‌کنندهٔ کامل */

function status() {
  return { running, progress, last_check: lastCheck };
}

/* ── حجم نصب‌کنندهٔ کامل از صفحهٔ انتشار (برای نمایش «چقدر صرفه‌جویی شد») ── */
async function fullInstallerInfo() {
  if (process.env.PAYESH_RELEASE_INFO === '0') return null;
  if (releaseInfo && Date.now() - releaseInfo.at < 30 * 60_000) return releaseInfo;
  try {
    const txt = await get('https://api.github.com/repos/' + REPO + '/releases/tags/continuous', { timeoutMs: 6000 });
    const j = JSON.parse(txt);
    const assets = Array.isArray(j.assets) ? j.assets : [];
    const pick = /setup.*\.exe$/i;
    const exe = assets.find(a => pick.test(a.name || '')) || assets.find(a => /\.apk$/i.test(a.name || ''));
    releaseInfo = {
      at: Date.now(),
      pageUrl: j.html_url || ('https://github.com/' + REPO + '/releases/tag/continuous'),
      exe: exe ? { name: exe.name, size: Number(exe.size) || 0, url: exe.browser_download_url } : null,
      publishedAt: j.published_at || '',
      notes: j.body || '',
    };
    return releaseInfo;
  } catch (e) {
    releaseInfo = { at: Date.now(), error: errText(e), exe: null, pageUrl: 'https://github.com/' + REPO + '/releases' };
    return releaseInfo;
  }
}

/** تصویر وضعیت — دقیقاً همان شکل snapshot در k3-reval/src/updater.js */
function snapshot(store) {
  const local = localManifest();
  const p = lastPlan;
  const info = releaseInfo || {};
  const fullSize = (info.exe && info.exe.size) || 0;
  const patchBytes = p ? Number(p.total_size) || 0 : 0;
  const st = progress.state === 'done' ? (p && p.available ? 'available' : 'latest') : progress.state;
  const total = progress.total || (p ? (p.changed || []).length : 0);
  const percent = progress.state === 'ready' ? 100
    : total ? Math.round((progress.done / total) * 100) : (progress.state === 'done' ? 100 : 0);
  return {
    status: st,
    current: local.version,
    latest: (p && p.remote_version) || (store ? (store.getMeta('update:checked', null) || {}).version : null) || null,
    hasUpdate: !!(p && p.available),
    notes: (p && p.notes) || [],
    pageUrl: info.pageUrl || ('https://github.com/' + REPO + '/releases'),
    files: (p && p.counts) || { changed: 0, client: 0, server: 0, removed: 0 },
    sizeKb: Math.round(patchBytes / 1024),
    sizeMb: Math.round((patchBytes / 1048576) * 100) / 100,
    percent,
    receivedKb: Math.round((progress.bytes || 0) / 1024),
    totalKb: Math.round(patchBytes / 1024),
    error: progress.error || (p && !p.ok ? (p.error || 'source_unreachable') : ''),
    errorText: progress.error ? errFa(progress.error) : '',
    checkedAt: lastCheck ? lastCheck.at : null,
    ready: progress.state === 'ready',
    mode: p && p.available ? 'patch' : 'full',
    usedPatch: !!(p && p.available && patchBytes),
    fullMb: fullSize ? Math.round((fullSize / 1048576) * 10) / 10 : 0,
    savedMb: fullSize && patchBytes ? Math.max(0, Math.round(((fullSize - patchBytes) / 1048576) * 10) / 10) : 0,
    needsRestart: !!(p && p.needs_restart),
    source: p && p.source ? String(p.source).replace(/^https?:\/\//, '') : '',
    running,
  };
}

/* پیام فارسیِ خطاها — هیچ کد خامی به کاربر نشان داده نمی‌شود */
function errFa(code) {
  const c = String(code || '');
  if (/timeout|ETIMEDOUT|abort/i.test(c)) return 'اینترنت کند است یا پاسخ نداد — چند لحظهٔ دیگر دوباره امتحان می‌شود';
  if (/HTTP 404/.test(c)) return 'نسخه‌ای در مخزن پیدا نشد';
  if (/HTTP 403|rate/i.test(c)) return 'مخزن موقتاً درخواست‌ها را محدود کرده — چند دقیقهٔ دیگر';
  if (/HTTP \d+/.test(c)) return 'مخزن پاسخ درست نداد (' + c + ')';
  if (/hash_mismatch|size_mismatch/.test(c)) return 'فایل دانلودشده سالم نبود و کنار گذاشته شد — دوباره تلاش کنید';
  if (/EACCES|EPERM|needs_admin|update_not_writable/.test(c)) return 'اجازهٔ نوشتن در پوشهٔ برنامه نبود — یک‌بار نصب‌کنندهٔ تازه را اجرا کنید';
  if (/source_unreachable/.test(c)) return 'هیچ‌کدام از آدرس‌های به‌روزرسانی در دسترس نبود — اینترنت سیستم را بررسی کنید';
  return c || 'خطای نامشخص';
}

/* ── دانلود و بررسی هش ────────────────────────────────────────────── */
async function downloadOne(base, file, stageRoot) {
  const url = base + file.path;
  const buf = await get(url, { timeoutMs: 20_000, binary: true });
  if (buf.length > MAX_FILE) throw new Error('too_large:' + file.path);
  if (Number(file.size) && buf.length !== Number(file.size)) throw new Error('size_mismatch:' + file.path);
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  if (file.sha256 && got !== file.sha256) throw new Error('hash_mismatch:' + file.path);
  const dest = path.join(stageRoot, file.path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return buf.length;
}

async function downloadAll(base, changed, stageRoot) {
  let i = 0, done = 0, bytes = 0;
  const workers = Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, changed.length || 1) }, async () => {
    while (i < changed.length) {
      const f = changed[i++];
      const n = await downloadOne(base, f, stageRoot);
      done++; bytes += n;
      progress = Object.assign({}, progress, { done, bytes });
    }
  });
  await Promise.all(workers);
  return { done, bytes };
}

/* ── اعمال ────────────────────────────────────────────────────────── */
async function apply(store, { force = true, by = 'manager', reuse = null } = {}) {
  if (running) return { ok: false, error: 'busy', progress };
  running = true;
  progress = { state: 'checking', version: null, done: 0, total: 0, bytes: 0, started_at: nowISO(), finished_at: null, error: null };
  const root = appRoot();
  let stage = null;
  let undo = null;
  try {
    const p = reuse && reuse.plan ? reuse.plan : await plan(store, { force });
    if (!p.ok) {
      const reason = p.error || 'source_unreachable';
      progress = Object.assign({}, progress, { state: 'error', error: reason, finished_at: nowISO() });
      return { ok: false, error: reason, errors: p.errors || [] };
    }
    // A previously staged plan must not bypass the downgrade guard either.
    if (process.env.PAYESH_HEADLESS === '1' && cmpVersion(p.remote_version, localManifest().version) < 0) {
      progress = Object.assign({}, progress, { state: 'error', error: 'downgrade_blocked', finished_at: nowISO() });
      return { ok: false, error: 'downgrade_blocked' };
    }
    // Revalidate staged plans before downloading, backing up or writing anything.
    if (typeof p.remote_version !== 'string' || !/^\d+\.\d+\.\d+$/.test(p.remote_version) ||
        !Array.isArray(p.changed) || !Array.isArray(p.removed) ||
        p.changed.some(f => !f || !isUpdatable(f.path)) || p.removed.some(rel => !isUpdatable(rel))) {
      progress = Object.assign({}, progress, { state: 'error', error: 'update_not_writable', finished_at: nowISO() });
      return { ok: false, error: 'update_not_writable' };
    }
    if (!p.base_fingerprint || p.base_fingerprint !== manifestFingerprint(localManifest())) {
      progress = Object.assign({}, progress, { state: 'error', error: 'stale_plan', finished_at: nowISO() });
      return { ok: false, error: 'stale_plan' };
    }
    if (!p.available) {
      progress = { state: 'idle', version: p.local_version, done: 0, total: 0, bytes: 0, started_at: null, finished_at: nowISO(), error: null };
      return { ok: true, applied: false, up_to_date: true, version: p.local_version };
    }
    if (!p.changed.length && !p.removed.length) {
      progress = { state: 'idle', version: p.remote_version, done: 0, total: 0, bytes: 0, started_at: null, finished_at: nowISO(), error: null };
      return { ok: true, applied: false, up_to_date: true, version: p.remote_version };
    }

    const version = p.remote_version;
    if (reuse && reuse.stage) {
      /* از قبل دانلود شده (مرحلهٔ «آمادهٔ نصب») */
      stage = reuse.stage;
      progress = Object.assign({}, progress, { state: 'installing', version, total: p.changed.length, done: p.changed.length });
    } else {
      stage = path.join(updatesDir(), 'stage-' + version);
      fs.rmSync(stage, { recursive: true, force: true });
      fs.mkdirSync(stage, { recursive: true });

      progress = Object.assign({}, progress, { state: 'downloading', version, total: p.changed.length });
      try {
        await downloadAll(p.source, p.changed, stage);
      } catch (e) {
        /* هیچ فایلی از برنامه هنوز دست نخورده است */
        progress = Object.assign({}, progress, { state: 'error', error: errText(e), finished_at: nowISO() });
        fs.rmSync(stage, { recursive: true, force: true });
        return { ok: false, error: 'download_failed', detail: errText(e), version };
      }
    }

    // The installed base can change during a download. Never apply a delta
    // calculated against a different manifest; a fresh plan is required.
    if (p.base_fingerprint !== manifestFingerprint(localManifest())) {
      if (stage && !(reuse && reuse.stage)) fs.rmSync(stage, { recursive: true, force: true });
      progress = Object.assign({}, progress, { state: 'error', error: 'stale_plan', finished_at: nowISO() });
      return { ok: false, error: 'stale_plan' };
    }
    /* ── نسخهٔ فعلی را کنار بگذار (برای بازگشت) ── */
    progress = Object.assign({}, progress, { state: 'applying' });
    const backupDir = path.join(backupsDir(), 'update-' + version);
    fs.rmSync(backupDir, { recursive: true, force: true });
    fs.mkdirSync(backupDir, { recursive: true });
    const local = localManifest();
    fs.writeFileSync(path.join(backupDir, '_manifest.json'), JSON.stringify(local, null, 2));

    const touched = p.changed.map(f => f.path).concat(p.removed);
    const backedUp = [];
    for (const rel of touched) {
      const src = path.join(root, rel);
      if (!isUpdatable(rel) || !fs.existsSync(src)) continue;
      const dst = path.join(backupDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      backedUp.push(rel);
    }
    // Preserve both the installation and writable-overlay entries before the
    // first mutation so an ordinary application error can be rolled back.
    const undoDir = path.join(backupDir, '_transaction');
    const entries = [];
    for (const rel of [...new Set(touched)]) {
      for (const [kind, base] of [['root', root], ['overlay', overlayDir()]]) {
        if (kind === 'overlay' && !rel.startsWith('client/')) continue;
        const target = path.join(base, kind === 'overlay' ? clientRel(rel) : rel);
        const backup = path.join(undoDir, kind, rel);
        const existed = fs.existsSync(target);
        if (existed) { fs.mkdirSync(path.dirname(backup), { recursive: true }); fs.copyFileSync(target, backup); }
        entries.push({ kind, rel, target, backup, existed });
      }
    }
    const manifestPath = path.join(releasesDir(), 'manifest.json');
    const historyPath = path.join(releasesDir(), 'history', version + '.json');
    for (const [kind, target] of [['manifest', manifestPath], ['history', historyPath]]) {
      const backup = path.join(undoDir, kind + '.json');
      const existed = fs.existsSync(target);
      if (existed) { fs.mkdirSync(path.dirname(backup), { recursive: true }); fs.copyFileSync(target, backup); }
      entries.push({ kind, target, backup, existed });
    }
    fs.mkdirSync(undoDir, { recursive: true });
    // This inventory supports complete manual rollback. It is not yet a
    // crash-recovery journal; a process interruption still requires recovery.
    fs.writeFileSync(path.join(undoDir, 'entries.json'), JSON.stringify({
      version: 1,
      entries: entries.map(({kind, rel, existed}) => ({kind, rel, existed})),
    }));
    undo = { entries, dirty: new Set(), backupDir };
    /* ── جای‌گذاری فایل‌های جدید ── */
    const written = [];
    const overlaid = [];
    const blocked = [];
    for (const f of p.changed) {
      if (!isUpdatable(f.path)) throw new Error('update_not_writable');
      const src = path.join(stage, f.path);
      const dst = path.join(root, f.path);
      try {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        const tmp = dst + '.new-' + process.pid;
        fs.copyFileSync(src, tmp);
        fs.renameSync(tmp, dst);
        undo.dirty.add(dst);
        if (f.kind === 'client') {
          const oldOverlay = path.join(overlayDir(), clientRel(f.path));
          try { fs.unlinkSync(oldOverlay); undo.dirty.add(oldOverlay); }
          catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
        }
        written.push(f.path);
        continue;
      } catch (e) {
        /* پوشهٔ نصب محافظت‌شده (مثل Program Files) → لایهٔ نوشتنی در data/app */
        if (!(e && (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EBUSY'))) throw e;
      }
      if (!isUpdatable(f.path)) throw new Error('update_not_writable');
      if (f.kind === 'client') {
        const dst2 = path.join(overlayDir(), clientRel(f.path));
        fs.mkdirSync(path.dirname(dst2), { recursive: true });
        undo.dirty.add(dst2);
        fs.copyFileSync(src, dst2);
        overlaid.push(f.path);
      } else {
        blocked.push(f.path);
      }
    }
    if (blocked.length) {
      const e = new Error('needs_admin: ' + blocked.slice(0, 5).join(', '));
      e.code = 'needs_admin';
      throw e;
    }

    /* ── حذف فایل‌هایی که در نسخهٔ نو نیستند ── */
    const deleted = [];
    for (const rel of p.removed) {
      if (!isUpdatable(rel)) throw new Error('update_not_writable');
      const dst = path.join(root, rel);
      try { fs.unlinkSync(dst); undo.dirty.add(dst); deleted.push(rel); }
      catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
      if (rel.startsWith('client/')) {
        const oldOverlay = path.join(overlayDir(), clientRel(rel));
        try { fs.unlinkSync(oldOverlay); undo.dirty.add(oldOverlay); }
        catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
      }
    }

    /* ── مانیفست و تاریخچهٔ محلی ── */
    const remote = p._manifest || remoteManifestCache() || {};
    fs.mkdirSync(releasesDir(), { recursive: true });
    undo.dirty.add(manifestPath);
    fs.writeFileSync(manifestPath, JSON.stringify(remote, null, 2));
    const histDir = path.join(releasesDir(), 'history');
    fs.mkdirSync(histDir, { recursive: true });
    undo.dirty.add(historyPath);
    fs.writeFileSync(historyPath, JSON.stringify(remote, null, 2));

    const record = {
      version, from_version: p.local_version, files: written.length + overlaid.length, removed: deleted.length,
      bytes: progress.bytes, restart: p.needs_restart, at: nowISO(), by,
      source: p.source, errors: p.errors || [], backed_up: backedUp.length,
      overlaid: overlaid.length, blocked: blocked.length,
      notes: (p._manifest && p._manifest.notes) || [],
    };
    if (store) {
      store.setMeta('update:last', record);
      store.setMeta('update:checked', { available: false, at: nowISO(), version });
      try { store.audit({ role: by, action: 'update_applied', collection: 'system', after: record }); } catch (e) { /* noop */ }
    }
    progress = { state: 'done', version, done: p.changed.length, total: p.changed.length, bytes: record.bytes, started_at: progress.started_at, finished_at: nowISO(), error: null };
    fs.rmSync(stage, { recursive: true, force: true });

    return {
      ok: true, applied: true, version, from_version: p.local_version,
      files: written.length + overlaid.length, removed: deleted.length, bytes: record.bytes,
      restart: !!p.needs_restart, source: p.source,
      overlaid: overlaid.length, blocked: blocked.length,
      notes: record.notes,
    };
  } catch (e) {
    const failures = [];
    if (undo) {
      for (const entry of undo.entries.slice().reverse()) {
        if (!undo.dirty.has(entry.target)) continue;
        try {
          if (entry.existed) {
            fs.mkdirSync(path.dirname(entry.target), { recursive: true });
            fs.copyFileSync(entry.backup, entry.target);
          } else {
            fs.rmSync(entry.target, { force: true });
          }
        } catch (restoreError) { failures.push(entry.target + ': ' + errText(restoreError)); }
      }
    }
    progress = Object.assign({}, progress, { state: 'error', error: errText(e), finished_at: nowISO() });
    if (failures.length) return { ok: false, error: 'rollback_failed', detail: failures.slice(0, 5).join('; '), backup: undo.backupDir };
    return { ok: false, error: e.code === 'needs_admin' ? 'needs_admin' : 'apply_failed', detail: errText(e), rolled_back: !!undo };
  } finally {
    running = false;
  }
}

function remoteManifestCache() {
  return cache && cache.value && cache.value.manifest ? cache.value.manifest : null;
}

/* ── مرحلهٔ ۱: دانلود (بدون دست زدن به برنامه) ────────────────────────
   فایل‌ها در پوشهٔ موقت کنار گذاشته می‌شوند و هش‌شان بررسی می‌شود.
   تا اینجا هیچ فایلی از برنامه عوض نشده است. */
async function download(store, { force = true } = {}) {
  if (running) return { ok: false, error: 'busy', state: snapshot(store) };
  running = true;
  progress = { state: 'checking', version: null, done: 0, total: 0, bytes: 0, started_at: nowISO(), finished_at: null, error: null };
  try {
    const p = await plan(store, { force });
    if (!p.ok) {
      progress = Object.assign({}, progress, { state: 'error', error: p.error || 'source_unreachable', finished_at: nowISO() });
      return { ok: false, error: p.error || 'source_unreachable', state: snapshot(store) };
    }
    if (!p.available || (!p.changed.length && !p.removed.length)) {
      progress = { state: 'done', version: p.remote_version, done: 0, total: 0, bytes: 0, started_at: progress.started_at, finished_at: nowISO(), error: null };
      return { ok: true, available: false, up_to_date: true, state: snapshot(store) };
    }
    const version = p.remote_version;
    const stage = path.join(updatesDir(), 'stage-' + version);
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    progress = { state: 'downloading', version, done: 0, total: p.changed.length, bytes: 0, started_at: nowISO(), finished_at: null, error: null };
    try {
      await downloadAll(p.source, p.changed, stage);
    } catch (e) {
      fs.rmSync(stage, { recursive: true, force: true });
      progress = Object.assign({}, progress, { state: 'error', error: errText(e), finished_at: nowISO() });
      return { ok: false, error: 'download_failed', detail: errText(e), state: snapshot(store) };
    }
    staged = { plan: p, stage };
    progress = { state: 'ready', version, done: p.changed.length, total: p.changed.length, bytes: progress.bytes, started_at: progress.started_at, finished_at: null, error: null };
    return { ok: true, available: true, ready: true, version, files: p.counts, bytes: progress.bytes, state: snapshot(store) };
  } catch (e) {
    progress = Object.assign({}, progress, { state: 'error', error: errText(e), finished_at: nowISO() });
    return { ok: false, error: 'download_failed', detail: errText(e), state: snapshot(store) };
  } finally {
    running = false;
  }
}

/* ── مرحلهٔ ۲: نصب آنچه دانلود شده (پشتیبان می‌گیرد و جای‌گذاری می‌کند) ── */
async function install(store, { by = 'manager' } = {}) {
  if (!staged) {
    /* اگر چیزی آماده نیست، همان مسیر کامل (دانلود و نصب) انجام می‌شود */
    return apply(store, { force: true, by });
  }
  const reuse = staged;
  staged = null;
  const r = await apply(store, { by, reuse });
  if (r && r.ok) { try { fs.rmSync(reuse.stage, { recursive: true, force: true }); } catch (e) { /* بی‌صدا */ } }
  return r;
}

function clearStaged() {
  try { if (staged && staged.stage) fs.rmSync(staged.stage, { recursive: true, force: true }); } catch (e) { /* بی‌صدا */ }
  staged = null;
  if (progress.state === 'ready') progress = { state: 'idle', version: null, done: 0, total: 0, bytes: 0, started_at: null, finished_at: null, error: null };
}

/* ── بازگشت به نسخهٔ قبلی ─────────────────────────────────────────── */
function rollback(store) {
  const last = store ? store.getMeta('update:last', null) : null;
  if (!last || !last.version) return { ok: false, error: 'nothing_to_rollback' };
  if (typeof last.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(last.version)) return { ok: false, error: 'rollback_inventory_invalid' };
  const backupDir = path.join(backupsDir(), 'update-' + last.version);
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(backupDir, '_manifest.json'), 'utf8')); }
  catch (e) { return { ok: false, error: 'backup_missing' }; }

  const root = appRoot();
  const undoDir = path.join(backupDir, '_transaction');
  let inventory;
  try { inventory = JSON.parse(fs.readFileSync(path.join(undoDir, 'entries.json'), 'utf8')); }
  catch (e) { return { ok: false, error: 'rollback_inventory_missing' }; }
  if (!inventory || inventory.version !== 1 || !Array.isArray(inventory.entries)) return { ok: false, error: 'rollback_inventory_invalid' };
  const items = [];
  for (const entry of inventory.entries) {
    if (!entry || typeof entry.existed !== 'boolean') return { ok: false, error: 'rollback_inventory_invalid' };
    let target, backup;
    if (entry.kind === 'root' || entry.kind === 'overlay') {
      if (!isUpdatable(entry.rel) || (entry.kind === 'overlay' && !entry.rel.startsWith('client/'))) return { ok: false, error: 'rollback_inventory_invalid' };
      target = path.join(entry.kind === 'root' ? root : overlayDir(), entry.kind === 'root' ? entry.rel : clientRel(entry.rel));
      backup = path.join(undoDir, entry.kind, entry.rel);
    } else if (entry.kind === 'manifest' || entry.kind === 'history') {
      target = entry.kind === 'manifest' ? path.join(releasesDir(), 'manifest.json') : path.join(releasesDir(), 'history', last.version + '.json');
      backup = path.join(undoDir, entry.kind + '.json');
    } else return { ok: false, error: 'rollback_inventory_invalid' };
    if (entry.existed && !fs.existsSync(backup)) return { ok: false, error: 'backup_missing' };
    items.push({ target, backup, existed: entry.existed, kind: entry.kind });
  }
  if (items.filter(x => x.kind === 'manifest').length !== 1 || items.filter(x => x.kind === 'history').length !== 1) return { ok: false, error: 'rollback_inventory_invalid' };
  // Restore code and overlay before publishing the previous manifest.
  const ordered = items.filter(x => x.kind !== 'manifest').concat(items.filter(x => x.kind === 'manifest'));
  let restored = 0;
  try {
    for (const item of ordered) {
      if (item.existed) {
        fs.mkdirSync(path.dirname(item.target), { recursive: true });
        fs.copyFileSync(item.backup, item.target);
      } else fs.rmSync(item.target, { force: true });
      restored++;
    }
  } catch (e) { return { ok: false, error: 'rollback_failed', detail: errText(e), files: restored }; }
  store.setMeta('update:last', { rolled_back: true, version: last.version, to_version: manifest.version, at: nowISO(), files: restored });
  return { ok: true, rolled_back: true, version: manifest.version, files: restored, restart: true };
}

/* ── بررسی خودکار دوره‌ای ─────────────────────────────────────────── */
let timer = null;
let lastCheck = null;

async function tick(store, { onApply } = {}) {
  try {
    /* دیتابیس بسته‌شده: هیچ کاری نکنیم (نه crash). این حالت واقعی است:
       پنجرهٔ راه‌اندازی مجدد، بین closeServerForRestart و خروج فرآیند. */
    if (store && store.closed) return { ok: false, available: false, error: 'store_closed' };
    const p = await plan(store, { force: true });
    lastCheck = { at: nowISO(), available: !!p.available, version: p.remote_version || null, error: p.ok ? null : p.error };
    if (store) store.setMeta('update:checked', lastCheck);
    if (p.ok && p.available && autoApplyEnabled(store) && typeof onApply === 'function') {
      await onApply(p);
    }
    return p;
  } catch (e) {
    return { ok: false, available: false, error: errText(e) };
  }
}

function start(store, { onApply, everyMs = 15 * 60_000 } = {}) {
  if (timer) clearInterval(timer);
  const safeTick = () => {
    try {
      if (store && store.closed) return;
      if (!autoCheckEnabled(store)) return;
      tick(store, { onApply }).catch(() => {});
    } catch (e) {
      /* خطای «database is not open» و هر خطای مشابه: این تایمر هرگز
         نباید فرآیند را بیاندازد — سرور در حال خاموش‌شدن است. */
    }
  };
  /* اولین بررسی کمی بعد از بالا آمدن سرور (تا راه‌اندازی کند نشود) */
  setTimeout(safeTick, 12_000).unref?.();
  timer = setInterval(safeTick, everyMs);
  timer.unref?.();
  return timer;
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = {
  plan, apply, download, install, clearStaged, snapshot, rollback, status, start, stop, tick,
  localManifest, remoteManifest, bases, appRoot, fullInstallerInfo, errFa,
  autoCheckEnabled, autoApplyEnabled, isUpdatable, cmpVersion,
};
