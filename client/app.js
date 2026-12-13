/* ═══════════════════════════════════════════════════════════════════
   پایش-لوکال — هستهٔ کلاینت (بدون چارچوب، بدون CDN)
   ذخیره‌سازی: IndexedDB برای داده + localStorage برای توکن/صف
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

/* با build-release هم‌تراز می‌شود؛ برای تشخیص «نسخهٔ کهنه در حافظهٔ مرورگر» */
const CLIENT_VERSION = '1.3.15';

/* ── حالت «همه‌چیز داخل برنامه» (اندروید/ویندوز بسته‌بندی‌شده) ──────────
   وقتی فایل‌ها روی خودِ دستگاه اجرا می‌شوند (و نه از خود سرور)، آدرس سرور
   از بیرون تزریق می‌شود: window.PAYESH_API_BASE = "https://…" */
const API_BASE = String(window.PAYESH_API_BASE || '').replace(/\/+$/, '');
const BUNDLED = !!window.PAYESH_BUNDLED;
const apiUrl = (path) => (API_BASE ? API_BASE + path : path);

/* حالت «گوشی/بدون سرور»: کل برنامه روی خودِ دستگاه، با داده و ورودی
   صندوقچهٔ ابری. اگر سرور مدرسه پیدا شود، همان مسیر عادی مقدم است. */
let PHONE_MODE = false;

const S = {
  online: navigator.onLine,
  server: { ok: false, version: '0.0.0', school: null, setupDone: false },
  deviceToken: localStorage.getItem('payesh.device') || '',
  session: localStorage.getItem('payesh.session') || '',
  /* ردیف ۱۸۷: S.role همیشه «نقشِ مجوز» است (معاون ⇒ مدیر)؛ نقشِ ذخیره‌شده در S._role */
  user: null, _role: null, boot: null,
  get role() { return permRole(this._role); },
  set role(v) { this._role = v == null ? null : String(v); },
  data: {},                 /* collection -> Map(id -> row) */
  /* صف/بررسی ماندگار: اگر حافظهٔ دستگاه خراب یا نیم‌نوشته باشد، برنامه باید
     باز هم بالا بیاید (ردیف ۲۳۹-الف) — مقدار سالم «فهرست خالی» است، نه کرش. */
  queue: [],                /* بلافاصله زیر از حافظهٔ سالم پر می‌شود */
  /* D‑28: تعارض/ردی که باید تصمیم‌گیری شود — هرگز خاموش دور ریخته نمی‌شود */
  review: [],               /* بلافاصله زیر از حافظهٔ سالم پر می‌شود */
  lastSync: localStorage.getItem('payesh.sync_at') || '',
  route: 'home', params: {},
  modal: null, busy: false,
  clockOffset: 0,
  update: null,
  remote: null,             /* وضعیت به‌روزرسانی درجا از مخزن (مدیر) */
  remoteBusy: false,
  outbox: null,             /* وضعیت صندوقچهٔ آفلاین (ابر) */
  tunnelBusy: false,
  tempId: -1,
  syncing: false,
  creds: undefined,         /* رمز جاری کاربران (فقط مدیر) */
};

/* ردیف ۱۸۷: همان server/policy.js `permRole` — معاون دقیقاً همهٔ دسترسی‌های مدیر را دارد */
function permRole(role) {
  const r = role == null ? '' : String(role);
  return r === 'vice' || r === 'deputy' ? 'manager' : (r || null);
}
/* ردیف ۲۳۹-الف: خواندن ماندگارِ صف/بررسی هرگز نباید بالا آمدن برنامه را بیندازد.
   JSON خراب/نیم‌نوشته (حافظهٔ پر، بسته‌شدن وسط نوشتن) ⇒ فهرست خالی؛
   محتوای صفِ واقعی از صندوقچهٔ IndexedDB بازخوانی می‌شود (outboxInstance). */
function safeStoredArray(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}
S.queue = safeStoredArray('payesh.queue');
S.review = safeStoredArray('payesh.review');
/* نقشِ نمایشی (برای برچسب‌ها): همان نقشی که روی کاربر ذخیره شده */
function roleTitle() { return (S.user && S.user.role) || S._role || S.role || ''; }

/* ── ابزارهای پایه ─────────────────────────────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fa = n => String(n == null ? '' : n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const norm = s => String(s == null ? '' : s).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const alphaKey = s => String(s == null ? '' : s).normalize('NFKC')
  .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').replace(/[ؤ]/g, 'و').replace(/[ةۀ]/g, 'ه')
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\u200c\u200f\u200e]/g, ' ').replace(/\s+/g, ' ').trim();
const alphaCompare = (a, b) => alphaKey(a).localeCompare(alphaKey(b), 'fa', { sensitivity: 'base', numeric: true });
const alphaSort = (arr, f) => arr.slice().sort((a, b) => alphaCompare(f ? a[f] : a, f ? b[f] : b));
const now = () => new Date(Date.now() + S.clockOffset);
const todayISO = () => now().toISOString().slice(0, 10);
const uid = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 9));
const byId = (c, id) => (S.data[c] && S.data[c].get(Number(id))) || null;
const list = c => (S.data[c] ? [...S.data[c].values()] : []);
const sortBy = (arr, f) => alphaSort(arr, f);

/* ── تاریخ شمسی ─────────────────────────────────────────────────── */
function toJalali(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) - 80 + gd + gdm[gm - 1];
  jy += 33 * Math.floor(days / 12053); days %= 12053;
  jy += 4 * Math.floor(days / 1461); days %= 1461;
  /* row 73: days = 0 is 1 Farvardin of jy itself (was jy - 1 on 68 Nowruz days 1900–2150). */
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}
const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const J_DAYS = ['شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];
function jdate(iso) {
  if (!iso) return '—';
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (isNaN(d)) return '—';
  const [jy, jm, jd] = toJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return `${jd} ${J_MONTHS[jm - 1]} ${jy}`;
}
function weekdayIndex(d = now()) { return (d.getDay() + 1) % 7; }
function toMin(t) {
  const s = norm(String(t || '')).split(':');
  return (Number(s[0]) || 0) * 60 + (Number(s[1]) || 0);
}
function nowMin() { const d = now(); return d.getHours() * 60 + d.getMinutes(); }
function time24(value, withSeconds) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d)) return '—';
  const pad = n => String(n).padStart(2, '0');
  return fa(pad(d.getHours()) + ':' + pad(d.getMinutes()) + (withSeconds ? ':' + pad(d.getSeconds()) : ''));
}
function clock24(value) {
  const raw = norm(String(value || '')).trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(value || '');
  const h = Number(m[1]), min = Number(m[2]);
  return h <= 23 && min <= 59 ? String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0') : String(value || '');
}
function parseJalaliIso(value) {
  if (typeof impJalaliToIso !== 'function' || typeof impIsoToJalali !== 'function') return '';
  const raw = norm(String(value || '').trim());
  const match = raw.match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})$/);
  if (!match) return '';
  const iso = impJalaliToIso(raw);
  if (!iso) return '';
  const back = norm(impIsoToJalali(iso)).match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!back || Number(match[1]) !== Number(back[1]) || Number(match[2]) !== Number(back[2]) || Number(match[3]) !== Number(back[3])) return '';
  return iso;
}
function jalaliDateControl(name, isoValue, options) {
  const o = options || {};
  const target = String(o.target || name || '');
  const rawValue = String(isoValue || '').trim().slice(0, 10);
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(rawValue) ? rawValue : parseJalaliIso(rawValue);
  const jalali = typeof impIsoToJalali === 'function' && iso ? fa(impIsoToJalali(iso)) : '';
  const required = o.required ? ' required aria-required="true"' : '';
  const displayId = o.id ? String(o.id) + '-jalali' : '';
  const focusKey = o.focusKey ? `data-focus-key="${esc(o.focusKey)}"` : '';
  const hiddenId = o.id ? String(o.id) : '';
  const maxWidth = o.maxWidth ? `max-width:${esc(o.maxWidth)};` : '';
  const extraClass = o.className ? ' ' + esc(o.className) : '';
  const hiddenName = name ? `name="${esc(name)}"` : '';
  const bindState = o.bindState ? `data-set="${esc(target)}"` : '';
  return `<span class="jalali-date-control" style="${maxWidth}">
    <input ${displayId ? `id="${esc(displayId)}"` : ''} ${focusKey} class="input ltr jalali-date${extraClass}" type="text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="۱۴۰۵/۰۱/۰۱" data-jalali-date="${esc(target)}" value="${esc(jalali)}"${required}>
    <input type="hidden" ${hiddenName} ${hiddenId ? `id="${esc(hiddenId)}"` : ''} data-jalali-value="${esc(target)}" ${bindState} value="${esc(iso)}">
  </span>`;
}
function markControlInvalid(control) {
  if (!control || !control.classList) return;
  control.classList.add('input-invalid'); control.setAttribute('aria-invalid', 'true');
  const field = control.closest && control.closest('.field');
  if (field) field.classList.add('field-invalid');
  const form = control.closest && control.closest('form');
  if (form) form.classList.add('was-validated');
}
function clearControlInvalid(control) {
  if (!control || !control.classList) return;
  control.classList.remove('input-invalid'); control.removeAttribute('aria-invalid');
  const field = control.closest && control.closest('.field');
  if (field && !field.querySelector('.input-invalid')) field.classList.remove('field-invalid');
}
function controlIsMissing(control) {
  if (!control) return false;
  if (control.hasAttribute('data-jalali-date')) {
    const raw = String(control.value || '').trim();
    if (!raw && !control.required && !control.hasAttribute('data-required')) return false;
    return !raw || !parseJalaliIso(raw);
  }
  if (control.hasAttribute('data-clock-24h')) return !(typeof schedTime === 'function' && schedTime(control.value));
  if (!(control.required || control.hasAttribute('data-required'))) return false;
  if (control.type === 'checkbox' || control.type === 'radio') return !control.checked;
  return !String(control.value == null ? '' : control.value).trim();
}
function validateRequiredForm(form) {
  if (!form) return true;
  form.classList.add('was-validated');
  const controls = [...form.querySelectorAll('input,select,textarea')].filter(el => el.required || el.hasAttribute('data-required') || el.hasAttribute('data-jalali-date') || el.hasAttribute('data-clock-24h'));
  const invalid = controls.filter(controlIsMissing);
  invalid.forEach(markControlInvalid);
  if (!invalid.length) return true;
  try { invalid[0].focus({ preventScroll: false }); invalid[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* older webview */ }
  toast('موارد مشخص‌شده را تکمیل یا اصلاح کنید', 'err');
  return false;
}
function syncJalaliDateControl(input, commit) {
  const target = String(input.getAttribute('data-jalali-date') || '');
  const raw = String(input.value || '').trim();
  const iso = raw ? parseJalaliIso(raw) : '';
  const form = input.closest('form');
  let hidden = form && form.querySelector(`[data-jalali-value="${target.replace(/["\\]/g, '')}"]`);
  if (!hidden) hidden = document.querySelector(`[data-jalali-value="${target.replace(/["\\]/g, '')}"]`);
  if (hidden) hidden.value = iso;
  if ((raw && !iso) || ((input.required || input.hasAttribute('data-required')) && !iso && form && form.classList.contains('was-validated'))) markControlInvalid(input);
  else clearControlInvalid(input);
  if (commit && target && hidden && hidden.hasAttribute('data-set')) {
    S[target] = iso;
    render();
  }
  return iso;
}

document.addEventListener('invalid', e => markControlInvalid(e.target), true);
document.addEventListener('input', e => {
  const el = e.target;
  if (el && el.hasAttribute && el.hasAttribute('data-jalali-date')) { syncJalaliDateControl(el, false); return; }
  if (el && el.classList && el.classList.contains('input-invalid') && !controlIsMissing(el)) clearControlInvalid(el);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el && el.hasAttribute && el.hasAttribute('data-jalali-date')) { syncJalaliDateControl(el, true); return; }
  if (el && el.classList && el.classList.contains('input-invalid') && !controlIsMissing(el)) clearControlInvalid(el);
});

/* ── ذخیره‌سازی IndexedDB ───────────────────────────────────────── */
let _idb = null;
const HAS_IDB = (() => { try { return typeof indexedDB !== 'undefined' && !!indexedDB.open; } catch (e) { return false; } })();
function idbOpen() {
  if (!HAS_IDB) return Promise.reject(new Error('no_idb'));
  if (_idb) return Promise.resolve(_idb);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('payesh_local', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => { _idb = req.result; resolve(_idb); };
    req.onerror = () => reject(req.error);
  });
}
function idbSet(key, value) {
  if (!HAS_IDB) { try { localStorage.setItem('payesh.cache.' + key, JSON.stringify(value)); } catch (e) { /* noop */ } return Promise.resolve(); }
  return idbOpen().then(db => new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  })).catch(() => { /* بی‌صدا */ });
}
function idbGet(key) {
  if (!HAS_IDB) { try { return Promise.resolve(JSON.parse(localStorage.getItem('payesh.cache.' + key))); } catch (e) { return Promise.resolve(null); } }
  return idbOpen().then(db => new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  })).catch(() => null);
}

function idbDelete(key) {
  if (!HAS_IDB) { try { localStorage.removeItem('payesh.cache.' + key); } catch (e) { /* noop */ } return Promise.resolve(); }
  return idbOpen().then(db => new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').delete(key);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  })).catch(() => { /* بی‌صدا */ });
}

/* ══════════ کش رمزشدهٔ دستگاه — ردیف ۴۴ ══════════════════════════
   دادهٔ مدرسه دیگر به‌صورت متن روشن در IndexedDB/localStorage نمی‌نشیند.
   کلید از «راز دستگاه» (توکن دستگاه) با PBKDF2 مشتق می‌شود و هیچ‌جا در
   کد/باندل/دیتابیس نیست؛ لایهٔ آن client/secure-web.js است.
   اگر محیط WebCrypto یا IndexedDB نداشته باشد (مرورگر بسیار قدیمی)،
   رفتار قبلی حفظ می‌شود؛ ولی در محیط امن، بدون کلید هیچ متنی نوشته
   نمی‌شود (حتی پیش از جفت‌سازی). */
const SECURE_CAPABLE = (() => {
  try {
    return typeof indexedDB !== 'undefined' && !!indexedDB.open
      && !!(globalThis.crypto && globalThis.crypto.subtle)
      && !!(globalThis.PayeshSecure && globalThis.PayeshSecure.SecureStore);
  } catch (e) { return false; }
})();
let _secure = null, _secureKey = '';
async function secureCache() {
  if (!SECURE_CAPABLE) return null;
  const secret = String(S.deviceToken || '');
  if (secret.length < 8) return null;
  if (_secure && _secureKey === secret) return _secure;
  try {
    if (_secure) { try { _secure.close(); } catch (e) { /* noop */ } }
    _secure = await globalThis.PayeshSecure.SecureStore.open({ name: 'payesh_cache_secure', secret });
    _secureKey = secret;
    return _secure;
  } catch (e) { _secure = null; _secureKey = ''; return null; }
}
/* ردیف/FE-01 (بخش دوم، بند ۸): «دامنهٔ مدرسه» روی کش پایدار.
   علامت‌گذار (نام/شناسهٔ مدرسه) در localStorage می‌ماند — غیرمحرمانه و
   هم‌پایهٔ «payesh.lastuser» است. اگر کشِ ذخیره‌شده متعلق به مدرسهٔ
   دیگری باشد، به جای نمایشِ دادهٔ مدرسهٔ قبلی به کاربر تازه، کش
   باطل و null برمی‌گردد (یعنی pull تازه). مدرسهٔ ثبت‌شده در همین
   نشست برنده است. */
function schoolScope() {
  const s = S.server && S.server.school;
  let raw = '';
  if (s && typeof s === 'object') raw = s.id != null ? ('id:' + s.id) : ('name:' + (s.name || ''));
  else if (s) raw = 'name:' + String(s);
  raw = raw.trim().slice(0, 160);
  return raw;
}
async function wipeLocalCache() {
  try { await idbDelete('data'); } catch (e) { /* noop */ }
  try { const sc = await secureCache(); if (sc && sc.del) await sc.del('cache', 1); } catch (e) { /* noop */ }
  try { localStorage.removeItem('payesh.cache.data'); localStorage.removeItem('payesh.cache.saved_at'); } catch (e) { /* noop */ }
}

/* ══════════ مالکِ وضعیت پایدار وب — قرینهٔ DeviceOwner بومی (ردیف ۷۴) ══════════
   روی یک مرورگر ممکن است به‌ترتیب چند مدرسه باز شود. صف نوشته‌های
   ارسال‌نشده و مکان‌نماهای همگام‌سازی به «مدرسه/کاربر قبلی» تعلق دارند؛
   اگر بدون سنجش مالک، pull/flush برای مدرسهٔ تازه شروع شود:
     · نوشته‌های مدرسهٔ قبلی داخل پایگاه دادهٔ مدرسهٔ تازه می‌نشیند
       (همان «قاطی‌شدن اطلاعات مدرسه‌ها» و شمارش اشتباه کاربران)،
     · مکان‌نمای کهنه، pull مدرسهٔ تازه را خالی/کهنه می‌گذارد (و ETag
       کهنه می‌تواند «not_modified» بدهد؛ یعنی صفر بایت داده).
   قاعده (همان بومی): همان مالک ⇒ ادامه؛ مالک تازه و بدون نوشتهٔ
   ارسال‌نشده ⇒ پاک‌سازی وضعیت قبلی و pull از صفر؛ مالک تازه و صف پُر ⇒
   بلاک با پیام فارسی — هیچ ارسالی به سرور تازه نمی‌رود؛ کاربر قبلی باید
   یک‌بار وارد شود تا صفش به سرور خودش برود. */
const STATE_OWNER_KEYS = ['payesh.sync_at', 'payesh.sync_id', 'payesh.pull_etag',
  'payesh.scope_version',
  'payesh.live.seq', 'payesh.live.rev', 'payesh.live.core', 'payesh.live.persons'];

/* حالت بلاکِ ادعا: تا ورود دوبارهٔ کاربر قبلی، هیچ flush ای نباید اجرا شود */
let _stateBlocked = false;

function stateOwnerTag(school, user) {
  let sc = '';
  if (school && typeof school === 'object') sc = school.id != null ? ('id:' + school.id) : ('name:' + (school.name || ''));
  else if (school) sc = 'name:' + String(school);
  const uid = user && user.id != null ? 'u' + user.id : '';
  return sc.trim().slice(0, 160) + '/' + uid;
}

/* آخرین کاربرِ شناس‌شدهٔ همین مرورگر (payesh.lastuser) — برای نسبت‌دادن
   صفِ بی‌برچسبِ پیش از این رفع (مرورگری که همین‌حالا ارتقا می‌کند) */
function lastOwnerTag() {
  try {
    const lu = JSON.parse(localStorage.getItem('payesh.lastuser') || 'null');
    if (lu && (lu.user || lu.school)) return stateOwnerTag(lu.school, lu.user);
  } catch (e) { /* noop */ }
  return '';
}

async function claimClientState(owner) {
  if (!owner) return 'none';
  let prev = '';
  try { prev = localStorage.getItem('payesh.state.owner') || ''; } catch (e) { /* noop */ }
  if (prev === owner) { _stateBlocked = false; try { localStorage.removeItem('payesh.state.blocked'); } catch (e) { /* noop */ } return 'same'; }
  let active = S.queue.length + S.review.length;
  try {
    const ob = await outboxInstance();
    if (ob) { const st = await ob.stats(); active += Number(st.active || 0); }
  } catch (e) { /* بدون صندوقچه: آینهٔ localStorage کافی است */ }
  if (active > 0) {
    /* نوشته‌های ارسال‌نشده روی دستگاه هست: اگر مالکشان همین کاربر است
       (ریلود/ارتقا — برچسبِ پیش از این رفع ثبت نشده بود) ادامه می‌دهیم؛
       وگرنه بلاک — برچسب مالکِ قبلی می‌ماند تا ورودِ دوبارهٔ او صفش را
       به سرور خودش ببرد و بلاک باز شود. */
    if (!prev && lastOwnerTag() === owner) {
      try { localStorage.setItem('payesh.state.owner', owner); localStorage.removeItem('payesh.state.blocked'); } catch (e) { /* noop */ }
      _stateBlocked = false;
      return 'same';
    }
    _stateBlocked = true;
    try { localStorage.setItem('payesh.state.blocked', '1'); } catch (e) { /* noop */ }
    return 'blocked';
  }
  _stateBlocked = false;
  /* مالک تازه (یا نخستین) و بدون نوشتهٔ ارسال‌نشده: وضعیتِ وابسته به
     مالک قبلی پاک می‌شود — چیزی از دست نمی‌رود، چون چیزی در کار نبود.
     دادهٔ درون‌حافظه هم پاک می‌شود: ردیف‌های مدرسهٔ قبلی نباید در
     Maps همین نشست بمانند و با pull تازه قاطی شوند. */
  S.data = {};
  S.queue = []; S.review = []; S.lastSync = '';
  try {
    for (const k of ['payesh.queue', 'payesh.review', 'payesh.state.owner', 'payesh.state.blocked'].concat(STATE_OWNER_KEYS)) localStorage.removeItem(k);
  } catch (e) { /* noop */ }
  try { localStorage.setItem('payesh.state.owner', owner); } catch (e) { /* noop */ }
  return prev ? 'switched' : 'fresh';
}
async function cacheRead() {
  const want = schoolScope();
  if (want) {
    let saved = '';
    try { saved = localStorage.getItem('payesh.cache.school') || ''; } catch (e) { /* noop */ }
    if (saved && saved !== want) {
      /* کش متعلق به مدرسهٔ دیگر است؛ هیچ بایتی از آن نباید به این نشست برسد */
      await wipeLocalCache();
      try { localStorage.removeItem('payesh.cache.school'); } catch (e) { /* noop */ }
      return null;
    }
  }
  const sc = await secureCache();
  if (sc) {
    try {
      const row = await sc.get('cache', 1);
      if (row && row.data) return row.data;
    } catch (e) { /* کلید عوض شده ⇒ مسیر نسخهٔ قدیمی */ }
  }
  const legacy = await idbGet('data');
  /* مهاجرت یک‌باره: کش روشن قدیمی به مخزن رمزشده منتقل و از دیسک پاک می‌شود */
  if (legacy && sc) {
    try { await sc.put('cache', 1, legacy); await idbDelete('data'); } catch (e) { /* noop */ }
  }
  return legacy;
}
async function cacheWrite(plain) {
  const markScope = () => { const s = schoolScope(); if (s) { try { localStorage.setItem('payesh.cache.school', s); } catch (e) { /* noop */ } } };
  const sc = await secureCache();
  if (sc) {
    try { await sc.put('cache', 1, plain); await idbSet('saved_at', new Date().toISOString()); markScope(); return 'encrypted'; }
    catch (e) { /* پایین‌تر: اگر محیط امن است، نوشتن روشن ممنوع */ }
  }
  if (SECURE_CAPABLE) return 'skipped_no_key';   /* بدون کلید، متنی روی دیسک نمی‌نشیند */
  await idbSet('data', plain);
  await idbSet('saved_at', new Date().toISOString());
  markScope();
  return 'plaintext_legacy';
}

/* ذخیرهٔ کش با ادغام فراخوانی‌های پشت‌سرهم: پیش‌تر هر تغییر (و هنگام
   همگام‌سازی، هر دسته) کل دادهٔ مدرسه را از نو رشته‌سازی + AES-GCM و
   بازنویسی می‌کرد و رشتهٔ اصلی را می‌بست — همان مکثی که در همهٔ صفحه‌ها
   حس می‌شد. حالا در یک بازهٔ کوتاه فقط یک نوشتن انجام می‌شود؛ هنگام
   پنهان‌شدن/بسته‌شدن صفحه هم بی‌درنگ نوشته می‌شود تا چیزی از دست نرود.
   کش فقط کش است: منبع حقیقت سرور (یا صندوقچه) است و صف عملیات مسیر
   ماندگارِ جداگانه دارد. */
let _cacheTimer = null, _cacheWaiters = [];
function _writeCacheNow() {
  if (_cacheTimer) { clearTimeout(_cacheTimer); _cacheTimer = null; }
  const plain = {};
  for (const c of Object.keys(S.data)) plain[c] = [...S.data[c].values()];
  const p = cacheWrite(plain);
  const w = _cacheWaiters; _cacheWaiters = [];
  if (w.length) Promise.resolve(p).then(() => w.forEach(r => r()), () => w.forEach(r => r()));
  return p;
}
function saveCache() {
  return new Promise(resolve => {
    _cacheWaiters.push(resolve);
    if (_cacheTimer) return;
    _cacheTimer = setTimeout(() => { _writeCacheNow(); }, 250);
  });
}
/* بستن/پنهان‌شدن صفحه: کش همان لحظه روی دیسک بنشیند */
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && _cacheTimer) _writeCacheNow();
  });
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('pagehide', () => { if (_cacheTimer) _writeCacheNow(); });
}
/* ── صف عملیات: ماندگار روی دستگاه (ردیف ۴۰) ────────────────────────
   قبلاً این‌جا صف به ۵۰۰ عملیات آخر بریده و ذخیره می‌شد؛ صفِ بزرگ‌تر،
   کهنه‌ترین عملیاتش را **بی‌صدا** دور می‌ریخت (ریسک E‑14‑2). حالا:
     • منبع حقیقت، صندوقچهٔ ماندگار IndexedDB است (client/outbox-web.js)؛
     • localStorage فقط آینهٔ کشِ سازگاری است و اگر جا نشد، کش می‌رود،
       نه عملیات؛
     • سقف صف صریح است (QUEUE_CAP) و پر شدنش به کاربر نشان داده می‌شود. */
const QUEUE_CAP = 5000;
let _ob = null, _obPromise = null;

function outboxInstance() {
  if (_obPromise) return _obPromise;
  _obPromise = (async () => {
    try {
      const api = (typeof window !== 'undefined' && window.PayeshOutbox) || null;
      if (!api || !api.open) return null;
      _ob = await api.open(undefined, { capacity: QUEUE_CAP });
      /* پس از crash/restart: اجاره‌های رهاشده برمی‌گردند و عملیاتِ
         ارسال‌نشده دوباره در نمای صف قرار می‌گیرند — هیچ‌کدام گم نمی‌شود */
      await _ob.recover();
      const left = await _ob.list();
      for (const r of left) {
        if (r.state === 'blocked') continue;
        if (S.queue.some(q => q.uid === r.k)) continue;
        S.queue.push({
          uid: r.k, collection: r.collection, type: r.type,
          id: r.id == null || r.id < 0 ? undefined : r.id,
          localId: r.localId == null ? undefined : r.localId,
          data: r.payload || {}, base_version: r.base_version || 0, at: r.at,
        });
      }
      S.outbox = await _ob.stats();
      return _ob;
    } catch (e) { return null; }
  })();
  return _obPromise;
}

function mirrorQueue() {
  // Keep the previous recovery copy if quota/storage access fails.
  try { localStorage.setItem('payesh.queue', JSON.stringify(S.queue)); return true; }
  catch (e) { return false; }
}

function saveQueue() {
  const mirrored = mirrorQueue();
  S.queueSaving = true;
  /* بازبینی ۲۳۹ (CodeRabbit، نخ app.js:507): پس از تسویهٔ ذخیره — موفق یا
     ناموفق — نشانگرِ حالت همگام‌سازی همان لحظه بازنقاشی می‌شود؛ وگرنه
     نشانگر می‌تواند تا رندر بعدی روی «در حال ذخیره» بماند. */
  const repaint = () => { if (typeof updateTopChrome === 'function') updateTopChrome(); };
  return persistQueue().then(() => {
    S.queueSaving = false; S.queueStorageError = false; repaint(); return true;
  }, () => {
    S.queueSaving = false; S.queueStorageError = !mirrored; repaint();
    if (!mirrored && typeof toast === 'function') toast('ذخیرهٔ ماندگار انجام نشد؛ برنامه را نبندید و فضای دستگاه را بررسی کنید', 'err');
    return mirrored;
  });
}

let _queuePersisting = null, _queuePersistAgain = false;
function persistQueue() {
  _queuePersistAgain = true;
  if (_queuePersisting) return _queuePersisting;
  _queuePersisting = (async () => {
    do {
      _queuePersistAgain = false;
      const ob = await outboxInstance();
      if (!ob) {
        if (!mirrorQueue()) throw new Error('queue_storage_unavailable');
        continue;
      }
      // Serialize/coalesce writes; no old writer may resurrect an ACKed operation.
      for (const op of S.queue.slice()) {
        if (!S.queue.some(q => q.uid === op.uid)) continue;
        const r = await ob.enqueue(op);
        if (!r || !r.ok) throw new Error((r && r.error) || 'queue_storage_failed');
      }
      S.outbox = await ob.stats();
    } while (_queuePersistAgain);
  })().finally(() => { _queuePersisting = null; });
  return _queuePersisting;
}

/* افزودن یک عملیات با سقف صریح — پر بودن صف، عملیات تازه را می‌پذیرد
   ولی **هیچ عملیات قبلی را حذف نمی‌کند** و به کاربر خبر می‌دهد. */
function enqueueOp(op) {
  if (S.queue.length >= QUEUE_CAP) {
    S.queueFull = true;
    if (typeof toast === 'function') toast('صف ارسال پر است — تا همگام‌سازی بعدی تغییر تازه ثبت نمی‌شود', 'err');
    return false;
  }
  S.queue.push(op);
  saveQueue();
  if (typeof liveKick === 'function') liveKick();
  return true;
}
/* ردیف ۲۳۹-الف: ذخیرهٔ «بررسی مدیر» فقط بهترین‌تلاش است، هرگز نباید چرخهٔ
   صف را بیندازد. اگر حافظه پر/محدود شد: (۱) حالت درون‌حافظه‌ای سالم می‌ماند،
   (۲) پرچم خطا روشن می‌شود و یک‌بار به کاربر خبر داده می‌شود، (۳) صف طبق
   تصمیم سرور عادی تسویه می‌شود — وگرنه پرتابِ اینجا همان ردشده‌ها را در صف
   نگه می‌داشت و در تلاش بعدی ردیف بررسی تکراری می‌ساخت. */
function saveReview() {
  try {
    localStorage.setItem('payesh.review', JSON.stringify(S.review));
    S.reviewStorageError = false;
    return true;
  } catch (e) {
    if (!S.reviewStorageError && typeof toast === 'function')
      toast('فهرست بررسی در حافظهٔ دستگاه ثبت نشد — فضای دستگاه را بررسی کنید', 'err');
    S.reviewStorageError = true;
    return false;
  }
}
/* ردیف ۲۳۹-الف: ورودِ بررسی فقط یک‌بار به‌ازای هر (نوع، uid) — تلاش دوبارهٔ
   flush نباید ردیف تکراری بسازد. قرارداد در flushQueue «درون‌خطی» اعمال
   می‌شود (برش‌های vm بدون وابستگی به تعریف بیرونی؛ بازبینی مستقل ۲۳۹، ج۴)
   — تابع جدا نگه‌داشته نشد تا دو پیاده‌سازی موازی واگرا نشوند. */

/* F‑01: پاک‌سازی یک‌بارهٔ رمزهای خامِ کش‌شده از نسخه‌های قبلی */
(function purgeCachedPasswords() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!/^payesh\.cache\.|^payesh\.lastuser$/.test(k)) continue;
      const v = localStorage.getItem(k);
      if (!v || v.indexOf('password_plain') < 0) continue;
      localStorage.setItem(k, v.replace(/"password_plain":("[^"]*"|null),?/g, '').replace(/,"password_plain":("[^"]*"|null)/g, ''));
    }
  } catch (e) { /* noop */ }
})();

/* ── ارتباط با سرور ─────────────────────────────────────────────── */
/* ── «یک‌بار ورود، همیشه داخل» ────────────────────────────────────────
   اگر نشست منقضی شد ولی این دستگاه قبلاً به حساب گره خورده، بی‌صدا
   نشست تازه می‌گیریم؛ کاربر دوباره رمز نمی‌زند. */
let refreshing = null;
/* ردیف ۶۵: توکن دستگاه با هر refresh می‌چرخد. چند زبانه سهم مشترکی از localStorage
   دارند؛ پس همیشه تازه‌ترین توکن را از آن‌جا می‌خوانیم تا زبانه‌ای با توکن کهنهٔ
   درون حافظه، «استفادهٔ دوباره» حساب نشود و دستگاه باطل نشود. */
function currentDeviceToken() {
  try { const t = localStorage.getItem('payesh.device'); if (t) S.deviceToken = t; } catch (e) { /* noop */ }
  return S.deviceToken;
}
/* سقف زمانی سخت برای هر درخواست شبکه: روی اینترنت ضعیف/نیمه‌قطع، fetch بدون
   سقف می‌تواند بی‌نهایت آویزان بماند و کاربر را پشت صفحهٔ خالی نگه دارد.
   با قطع به‌موقع، مسیرهای موجود (صف آفلاین، تلاش دوباره، حالت گوشی) فعال می‌شوند. */
function fetchTimeout(url, opts = {}, ms = 30_000) {
  if (typeof AbortController === 'undefined') return fetch(url, opts);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, Object.assign({}, opts, { signal: ctrl.signal })).then(
    (r) => { clearTimeout(t); return r; },
    (e) => {
      clearTimeout(t);
      if (e && e.name === 'AbortError') { const err = new Error('timeout'); err.code = 'timeout'; throw err; }
      throw e;
    });
}

async function silentRefresh() {
  if (!currentDeviceToken()) return false;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const res = await fetchTimeout(apiUrl('/api/auth/refresh'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ device_token: currentDeviceToken() }),
        cache: 'no-store',
      }, 15_000);
      const data = await res.json().catch(() => null);
      if (data && data.error === 'device_revoked') { await handleDeviceRevoked(data.reason || 'device_revoked'); return false; }
      if (!res.ok || !data || !data.ok || !data.session) return false;
      if (data.device_token) saveDevice(data.device_token);   /* ردیف ۶۵: refresh چرخشی */
      saveSession(data.session.token);
      S.session = data.session.token;
      S.mustChange = !!data.must_change;
      if (data.user) {
        S.user = data.user; S.role = data.user.role;
        localStorage.setItem('payesh.lastname', data.user.name || '');
        try { localStorage.setItem('payesh.lastuser', JSON.stringify({ user: data.user, role: data.user.role, version: S.server.version, school: S.server.school })); } catch (e) { /* noop */ }
      }
      return true;
    } catch (e) { return false; }
    finally { setTimeout(() => { refreshing = null; }, 1500); }
  })();
  return refreshing;
}

/* ── در حالت گوشی هیچ سروری نیست ─────────────────────────────────────
   پیش‌تر این‌جا خطا پرتاب می‌شد و کاربر (هر نقشی، از جمله ولی) به دیوار
   «نیازمند سیستم مدرسه» می‌خورد — حتی برای کاری که روی گوشی کاملاً ممکن
   بود. حالا به‌جای خطا، یک پاسخ خالی و بی‌خطر برمی‌گردد: خواندن‌ها چیزی
   اضافه نمی‌کنند (دادهٔ محلی/صندوقچه همان‌جا هست) و نوشتن‌ها از مسیر
   صف → صندوقچه می‌روند. هیچ کاربری به این دیوار نمی‌خورد. */
function phoneApiStub(path, opts) {
  const method = String((opts && opts.method) || 'GET').toUpperCase();
  const at = new Date().toISOString();
  if (method !== 'GET') return { ok: true, offline: true, queued: true, at };
  if (/\/api\/v1\/pull/.test(path)) {
    return { ok: true, offline: true, collections: {}, deleted: [], more: false, server_time: at };
  }
  if (/\/api\/live\/rev/.test(path)) return { ok: true, offline: true, rev: '', every_ms: 1000, cloud: true };
  if (/\/api\/outbox\/state/.test(path)) return { ok: true, offline: true, pending: 0 };
  if (/\/api\/bootstrap/.test(path)) return { ok: true, offline: true, role: S.role, user: S.user };
  return { ok: true, offline: true };
}

async function api(path, opts = {}) {
  if (PHONE_MODE) return phoneApiStub(path, opts);
  const headers = { 'content-type': 'application/json' };
  if (S.session) headers.authorization = 'Bearer ' + S.session;
  if (opts.etag) headers['if-none-match'] = opts.etag;   /* ردیف ۴۲: delta */
  const res = await fetchTimeout(apiUrl(path), {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  }, Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 30_000);
  /* ۳۰۴ = «هیچ تغییری نیست»؛ بدنه‌ای برای خواندن وجود ندارد */
  if (res.status === 304) return { ok: true, not_modified: true, etag: res.headers.get('etag') || opts.etag || null };
  let data = null;
  try { data = await res.json(); } catch (e) { data = { ok: false, error: 'bad_response' }; }
  if (res.status === 401 && !opts.noAuthRedirect && !opts._retried && S.deviceToken) {
    /* نشست منقضی شده؟ بی‌صدا تازه‌اش می‌کنیم؛ ولی درخواست را کورکورانه
       دوباره نمی‌زنیم: نوشتن‌های غیرایدپوتنت با اجرای دوباره ممکن است
       دادهٔ تکراری/خطای دوباره بسازند. فقط خواندنی‌ها و درخواست‌های
       دارای کلید idempotency اجازهٔ تکرار دارند. */
    const m = String(opts.method || 'GET').toUpperCase();
    const safeRefire = m === 'GET' || m === 'HEAD' || m === 'OPTIONS'
      || opts.idempotent === true
      || !!(opts.body && typeof opts.body === 'object' && opts.body.idempotency_key);
    if (safeRefire && await silentRefresh()) return api(path, Object.assign({}, opts, { _retried: true }));
  }
  if (data && typeof data === 'object' && res.ok) data._etag = res.headers.get('etag') || null;
  if (data && data.error === 'device_revoked') {
    await handleDeviceRevoked('device_revoked');
    if (!opts.noAuthRedirect) { lockApp(); toast('این دستگاه از طرف مدیر باطل شده؛ دادهٔ محلی پاک شد', 'err'); }
  } else if (res.status === 401 && !opts.noAuthRedirect) { lockApp(); }
  if (!res.ok || data.ok === false) {
    const err = new Error((data && data.error) || ('HTTP ' + res.status));
    err.data = data; err.status = res.status;
    throw err;
  }
  return data;
}

/* پیام فارسی و روشن برای خطاهای سرور — هیچ کد انگلیسی به کاربر نشان داده نمی‌شود */
function friendlyError(e) {
  const raw = String((e && (e.message || e)) || '');
  const st = e && e.status;
  const map = {
    not_found: 'این کاربر در سیستم مدرسه هنوز ثبت نشده؛ تغییر شما ذخیره شد و با همگام‌سازی اعمال می‌شود',
    user_not_found: 'این کاربر در سیستم مدرسه پیدا نشد (شاید حذف شده باشد)',
    unauthorized: 'نشست شما منقضی شده — یک‌بار دوباره وارد شوید',
    forbidden: 'اجازهٔ این کار را ندارید',
    bad_password: 'رمز باید حداقل ۴ نویسه باشد',
    bad_phone: 'شمارهٔ همراه کامل نیست',
    duplicate_phone: 'این شماره برای کاربر دیگری ثبت شده است',
    no_national_id: 'کد ملی این کاربر ثبت نشده',
    rate_limited: 'کمی صبر کنید و دوباره بزنید',
    body_too_large: 'حجم اطلاعات زیاد بود',
    offline: 'سیستم مدرسه در دسترس نیست — تغییر ذخیره شد و با اتصال بعدی اعمال می‌شود',
    device_revoked: 'این دستگاه از طرف مدیر باطل شده و دادهٔ محلی پاک شد — برای ادامه دوباره جفت شوید',
    device_limit: 'تعداد دستگاه‌های این حساب به سقف رسیده — از «دستگاه‌ها» یک دستگاه قدیمی را باطل کنید یا از مدیر بخواهید',
  };
  if (map[raw]) return map[raw];
  if (st === 404) return map.not_found;
  if (st === 401) return map.unauthorized;
  if (st === 403) return map.forbidden;
  if (/Failed to fetch|NetworkError|load failed/i.test(raw)) return map.offline;
  /* کدهای ناشناختهٔ انگلیسی نباید خام به کاربر نشان داده شوند؛ پیام فارسی و روشن */
  if (/^[a-z0-9_.-]+$/i.test(raw)) return 'خطای نامشخص — لطفاً دوباره تلاش کنید';
  return raw || 'خطای نامشخص';
}

/* ══════════ نشانگر «در حال پردازش» ══════════
   برای کارهای چند ثانیه‌ای (مثل ثبت ۱۲۹ ردیف اکسل) تا کاربر فکر نکند
   برنامه هنگ کرده است. */
function busyOverlay(text, sub) {
  let el = document.getElementById('busy-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'busy-overlay';
    el.className = 'busy-overlay';
    el.innerHTML = '<div class="busy-box"><div class="spinner"></div>'
      + '<div class="busy-title" id="busy-title"></div>'
      + '<div class="busy-bar"><i id="busy-fill"></i></div></div>';
    document.body.appendChild(el);
  }
  el.style.display = 'flex';
  const t = document.getElementById('busy-title');
  /* فقط یک جمله: «در حال ثبت» — بدون توضیح اضافه */
  if (t) t.textContent = text || 'در حال ثبت';
  busyUpdate(0, 0);
  return el;
}
function busyUpdate(done, total) {
  /* فقط نوار پیشرفت؛ هیچ متنی نوشته نمی‌شود */
  const fill = document.getElementById('busy-fill');
  if (!fill) return;
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 35;
  fill.style.width = pct + '%';
  if (fill.parentNode) fill.parentNode.style.display = 'block';
}
function busyHide() {
  const el = document.getElementById('busy-overlay');
  if (el) el.style.display = 'none';
}

function toast(msg, kind = '') {
  const wrap = $('#toasts'); if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  wrap.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, 2600);
}

/* ── همگام‌سازی ─────────────────────────────────────────────────── */
function mergeRows(collections, deleted) {
  for (const name of Object.keys(collections || {})) {
    if (!S.data[name]) S.data[name] = new Map();
    for (const row of collections[name]) {
      const cur = S.data[name].get(Number(row.id));
      if (cur && (cur._version || 0) > (row._version || 0)) continue;
      S.data[name].set(Number(row.id), row);
    }
  }
  for (const d of deleted || []) {
    const m = S.data[d.collection];
    if (m) m.delete(Number(d.id));
  }
}

async function pullAll() {
  /* روی گوشی هیچ سروری نیست؛ داده از صندوقچه می‌آید (pullData) */
  if (PHONE_MODE) return;
  /* قرارداد Sync v1 (§۴): مکان‌نمای مرکب (since, since_id). بدون since_id،
     ردیف‌هایی که همان مهر زمانیِ مرز صفحه را دارند گم می‌شوند. */
  let since = S.lastSync || '1970-01-01T00:00:00.000Z';
  let sinceId = Number(localStorage.getItem('payesh.sync_id') || 0) || 0;
  /* ردیف ۲۲۷: نسخهٔ اسکوپِ شناخته‌شدهٔ دستگاه همراه مکان‌نما می‌رود؛ اگر عضویت
     عوض نشده باشد سرور فهرستِ کاربران/کلاس‌های درون‌اسکوپ را دوباره نمی‌فرستد
     (سرور همان pull بلوک scope را می‌دهد). این کلید در فهرست STATE_OWNER_KEYS
     است: با تعویض مدرسه/کاربر، ادعای مالکِ وضعیت آن را پاک می‌کند تا اسکوپ
     دستگاه تازه از صفر شناخته شود (همان قاعدهٔ ردیف ۷۴). */
  let scopeVer = '';
  try { scopeVer = String(localStorage.getItem('payesh.scope_version') || ''); } catch (e) { scopeVer = ''; }
  let guard = 0, serverTime = null, consumed = false, lastEtag = null;
  /* ردیف ۴۲: ETag ذخیره‌شده فقط برای همین مکان‌نما معتبر است */
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('payesh.pull_etag') || 'null'); } catch (e) { saved = null; }
  const connEtag = saved && saved.since === since && Number(saved.since_id) === sinceId ? saved.etag : null;
  while (guard++ < 60) {
    const r = await api('/api/v1/pull?since=' + encodeURIComponent(since) + '&since_id=' + sinceId +
      (scopeVer ? '&scope_version=' + encodeURIComponent(scopeVer) : ''),
      guard === 1 && connEtag ? { etag: connEtag } : {});
    if (r.not_modified) return false;                    /* چیزی عوض نشده: صفر بایت داده */
    if (r.scope && r.scope.version != null) {
      scopeVer = String(r.scope.version);
      try { localStorage.setItem('payesh.scope_version', scopeVer); } catch (e) { /* noop */ }
    }
    if (r.server_time) {
      serverTime = r.server_time;
      S.clockOffset = new Date(r.server_time).getTime() - Date.now();
    }
    mergeRows(r.collections, r.deleted);
    if (r._etag) lastEtag = r._etag;
    if (!r.more) { consumed = true; break; }
    since = r.next_since || r.server_time;
    sinceId = Number(r.next_id || 0) || 0;
  }
  if (serverTime && consumed) {
    S.lastSync = serverTime;
    /* ردیف ۲۳۹-الف: مکان‌نمای همگام‌سازی فقط بهترین‌تلاش؛ پرتاب حافظهٔ پر اینجا
       نباید چرخهٔ pull را بشکند (حالت درون‌حافظه‌ای سالم است و داده فقط
       دوباره می‌آید، نه گم می‌شود). */
    try {
      localStorage.setItem('payesh.sync_at', serverTime);
      /* مکان‌نمای مصرف‌شده تا server_time جلو رفت؛ id از صفر شروع می‌شود */
      localStorage.setItem('payesh.sync_id', '0');
      if (lastEtag) localStorage.setItem('payesh.pull_etag', JSON.stringify({ since: serverTime, since_id: 0, etag: lastEtag }));
      else localStorage.removeItem('payesh.pull_etag');
    } catch (e) { /* حافظهٔ پر: تلاش بعدی از مکان‌نمای کهنه می‌پرسد */ }
  }
  saveCache();
  return true;
}

async function flushQueue() {
  /* حکم دوم مالکِ وضعیت (ردیف ۷۴ وب): با بلاک‌بودن ادعا هیچ نوشته‌ای به
     سرور تازه نمی‌رود — حتی اگر مسیر دیگری flush را صدا بزند. */
  if (_stateBlocked) return { pushed: 0, blocked: true };
  if (!S.queue.length || S.syncing) return { pushed: 0 };
  /* روی گوشی، مقصدِ ثبت‌ها صندوقچهٔ ابری است، نه یک سرور */
  if (PHONE_MODE) {
    S.syncing = true;
    try { return { pushed: await pushQueueToOutbox() }; }
    finally { S.syncing = false; }
  }
  S.syncing = true;
  let pushed = 0;
  /* ردیف ۴۰: صندوقچهٔ ماندگار، پیش از هر ارسال، اجاره‌های رهاشده را
     برمی‌گرداند و دستهٔ جاری را «در حال ارسال» علامت می‌زند؛ پس اگر
     برنامه وسط درخواست بسته شود، همان عملیات با همان uid برمی‌گردد. */
  const ob = await outboxInstance();
  if (ob) { try { await ob.recover(); } catch (e) { /* noop */ } }
  let lastBatch = [];
  try {
    while (S.queue.length) {
      const batch = S.queue.slice(0, 120);
      lastBatch = batch;
      if (await saveQueue() === false) throw new Error('queue_not_durable');
      if (ob) { try { await ob.markInflight(batch.map(o => o.uid)); } catch (e) { /* noop */ } }
      const r = await api('/api/sync', { method: 'POST', body: { ops: batch }, noAuthRedirect: false });
      /* بازبینی ۲۳۹ (نخ sync.js:492 — رسیدِ پیش از ارتقا): پاسخِ duplicate:true
         «تصمیمِ» سرور است و عملیات را تثبیت می‌کند؛ فقط remap به idِ نامعتبر
         ممنوع است. create با localId منفی و رسید قدیمیِ بی-id: بدون remap تثبیت
         می‌شود (ردیف محلی منفی می‌ماند و pull رکورد واقعی را می‌آورد) — وگرنه
         فیلترِ قدیمیِ appliedIds همان عملیات را برای همیشه در صف گیر می‌انداخت
         (incomplete_sync_ack بی‌پایان). */
      const responses = new Map((r.applied || []).map(a => [a.uid, a]));
      for (const op of batch) {
        const ap = responses.get(op.uid);
        if (ap && ap.id != null && op.localId && op.localId < 0 &&
            Number.isInteger(Number(ap.id)) && Number(ap.id) > 0) remapLocal(op, ap.id, ap.version);
        if (ap) pushed++;
      }
      const rejected = r.rejected || [];
      const conflicts = r.conflicts || [];
      if (rejected.length) {
        const dead = new Set(rejected.map(x => x.uid));
        for (const r of rejected) {
          const entry = {
            kind: 'rejected', uid: r.uid, error: r.error || 'rejected',
            local: batch.find(op => op.uid === r.uid) || null,
            conflict_id: r.conflict_id == null ? null : r.conflict_id,
            at: new Date().toISOString(), status: 'needs_review',
          };
          /* dedupe درون‌خطی (همان قرارداد pushReview) — در برش‌های vm هم بدون
             وابستگی به تعریف بیرونی کار می‌کند و تلاش دوباره ردیف تکراری نمی‌سازد */
          if (!S.review.some(rv => rv.kind === entry.kind && rv.uid === entry.uid)) S.review.push(entry);
        }
        saveReview();
        S.queue = S.queue.filter(op => !dead.has(op.uid));
        toast(fa(rejected.length) + ' تغییر رد شد — نیازمند بررسی مدیر', 'err');
      }
      // Only an explicit ACK settles an operation. A partial/empty 200 is not an ACK.
      const done = new Set(responses.keys());
      S.queue = S.queue.filter(op => !done.has(op.uid));
      if (conflicts.length) {
        for (const c of conflicts) {
          /* D‑28: هر دو نسخه می‌مانند. نسخهٔ سرور نمایش داده می‌شود، ولی
             نسخهٔ محلی در فهرست «نیازمند بررسی» برای تصمیم مجاز نگه داشته
             می‌شود و هیچ‌گاه خودکار «حل‌شده» به حساب نمی‌آید. */
          const local = batch.find(op => op.uid === c.uid) || null;
          const entry = {
            kind: 'conflict', uid: c.uid, conflict_id: c.conflict_id == null ? null : c.conflict_id,
            collection: c.collection, id: c.id,
            server_version: c.server_version,
            local: local ? local.data : null, server: c.server || null,
            at: new Date().toISOString(), status: 'needs_review',
          };
          /* dedupe درون‌خطی — همان قرارداد pushReview (بدون وابستگی به برش بیرونی) */
          if (!S.review.some(rv => rv.kind === entry.kind && rv.uid === entry.uid)) S.review.push(entry);
          if (c.server) {
            if (!S.data[c.collection]) S.data[c.collection] = new Map();
            S.data[c.collection].set(Number(c.id), c.server);
          }
          S.queue = S.queue.filter(op => op.uid !== c.uid);
        }
        saveReview();
        toast('تعارض در ' + fa(conflicts.length) + ' رکورد — هر دو نسخه نگه داشته شد؛ نیازمند تصمیم', 'err');
      }
      /* فقط عملیاتی که سرور دربارهٔ آن تصمیم داده از صندوقچه حذف می‌شود */
      if (ob) {
        const remain = new Set(S.queue.map(o => o.uid));
        const settled = batch.map(o => o.uid).filter(u => !remain.has(u));
        if (settled.length) { try { await ob.ackMany(settled); } catch (e) { /* noop */ } }
      }
      saveQueue();
      const waiting = new Set(S.queue.map(o => o.uid));
      if (batch.some(o => waiting.has(o.uid))) throw new Error('incomplete_sync_ack');
    }
    saveCache();
  } catch (e) {
    /* در دسترس نبودن شبکه: دستهٔ ارسال‌شده با backoff برمی‌گردد و
       عملیات‌ها در صندوقچه می‌مانند (هیچ‌کدام دور ریخته نمی‌شود). */
    if (ob) { try { await ob.failMany(lastBatch.map(o => o.uid), (e && e.message) || 'network'); } catch (e2) { /* noop */ } }
    /* سرور در دسترس نیست: اگر روی گوشی هستیم، ثبت‌ها را مستقیم در
       صندوقچهٔ ابری می‌گذاریم تا اولین دستگاهِ روشن اعمالشان کند. */
    if (PHONE_MODE || BUNDLED) pushed += await pushQueueToOutbox();
  } finally {
    S.syncing = false;
  }
  return { pushed };
}

/* ── صف → صندوقچهٔ ابری (بدون سرور) ─────────────────────────────── */
async function pushQueueToOutbox() {
  if (!S.session && !(S.user && S.user.id)) return 0;
  if (!window.PayeshPhone) return 0;
  let sent = 0;
  for (const op of S.queue.slice()) {
    try {
      await window.PayeshPhone.send({
        uid: op.uid, user_id: S.user ? S.user.id : null, role: S.role || null,
        device_id: localStorage.getItem('payesh.device') || null, op,
      });
      S.queue = S.queue.filter(q => q.uid !== op.uid);
      sent++;
    } catch (e) {
      break; /* اینترنت نیست — صف دست‌نخورده می‌ماند */
    }
  }
  if (sent) { saveQueue(); saveCache(); }
  return sent;
}

function remapLocal(op, serverId, version) {
  const col = S.data[op.collection];
  if (!col) return;
  const row = col.get(op.localId);
  if (row) { col.delete(op.localId); row.id = serverId; row._version = version; col.set(serverId, row); }
  S.queue.forEach(q => {
    if (q.collection === op.collection && Number(q.id) === Number(op.localId)) q.id = serverId;
    if (q.data && Number(q.data.id) === Number(op.localId)) q.data.id = serverId;
  });
}

/* وضعیت صندوقچهٔ ابری — اگر اینترنت/ابر نبود، بی‌صدا نادیده گرفته می‌شود */
const SERVER_ROLES = ['manager', 'vice', 'teacher', 'staff'];
async function loadOutbox(silent = true) {
  if (!S.session || !S.online) return null;
  if (PHONE_MODE) {
    try {
      const pending = await window.PayeshPhone.pendingCount();
      S.outbox = { ok: true, phone: true, cloud: true, pending, last_drain: S.outbox && S.outbox.last_drain };
    } catch (e) { S.outbox = { ok: false, phone: true, pending: null }; }
    return S.outbox;
  }
  try {
    const r = await api('/api/outbox/state');
    S.outbox = r || {};
    if (SERVER_ROLES.includes(S.role) && (r.pending || 0) > 0) {
      const d = await api('/api/outbox/drain', { method: 'POST', body: {} });
      if (d && d.applied) {
        S.outbox = Object.assign({}, S.outbox, { pending: 0, last_drain: new Date().toISOString() });
        await pullAll();
        if (!silent) toast('ثبت‌های صندوقچه اعمال شد', 'ok');
      }
      const again = await api('/api/outbox/state').catch(() => null);
      if (again) S.outbox = again;
    }
    return S.outbox;
  } catch (e) { return null; }
}

async function syncNow(silent = true) {
  /* حکم دوم مالکِ وضعیت (ردیف ۷۴ وب): با بلاکِ ادعا هیچ همگام‌سازی‌ای —
     نه pull نه flush نه صندوقچه — نباید اجرا شود؛ وگرنه رویداد «online»
     (بدون نشست) از راه silentRefresh نشست تازه می‌سازد و مکان‌نماهای
     مالکِ بلاک‌شده با مکان‌نمای مدرسهٔ تازه بازنویسی می‌شود. */
  if (_stateBlocked) { if (!silent) toast('ارسال/دریافت تا ورود کاربر قبلی متوقف است', 'err'); return; }
  if (!S.online) { if (!silent) toast('اینترنت/شبکه در دسترس نیست — تغییرات در صف می‌مانند', 'err'); return; }
  if (PHONE_MODE) {
    await flushQueue();
    try {
      const data = await window.PayeshPhone.pullData(S.user);
      if (data && !data.missing) {
        /* همان مسیرِ مشترکِ pull (applyPulled) — پیش‌تر این‌جا حلقهٔ جداگانه‌ای
           بود که «فرزندان من» و مدرسه/کاربر را به‌روز نمی‌کرد؛ نتیجه: ولی
           پس از همگام‌سازیِ دستی پیوند تازه/لغوشده را نمی‌دید. */
        applyPulled(data);
        saveCache();
        if (!silent) toast('اطلاعات تازه شد', 'ok');
      } else if (!silent) toast('صندوقچهٔ ابری هنوز چیزی ندارد', 'err');
    } catch (e) { if (!silent) toast('به صندوقچه نرسیدیم', 'err'); }
    render();
    return;
  }
  try {
    await flushQueue();
    await pullAll();
    await loadOutbox(silent);
    if (!silent) toast('همگام‌سازی انجام شد', 'ok');
    render();
  } catch (e) {
    if (!silent) toast('همگام‌سازی ناموفق: ' + e.message, 'err');
  }
}

/* ══════════════════════════════════════════════════════════════════
   همگام‌سازی زنده — هر ۱ ثانیه، برای همه (مدیر، عوامل اجرایی، دبیر،
   دانش‌آموز، ولی) و روی همهٔ دستگاه‌ها.

   • هر تغییری که کاربر می‌دهد، همان لحظه به حافظهٔ مشترک می‌رود.
   • هر دستگاه هر ثانیه یک «مُهر» کوچک می‌خواند؛ اگر عوض شده باشد،
     همان لحظه دادهٔ تازه را می‌گیرد و صفحه را تازه می‌کند.
   • اگر دستگاه مقصد خاموش/آفلاین باشد، داده در حافظه می‌ماند و اولین
     ثانیه‌ای که آنلاین شود تحویلش می‌گیرد.
   ══════════════════════════════════════════════════════════════════ */
/* ردیف ۴۲ — همگام‌سازی کم‌هزینه: «polling ثابت» نداریم.
   حالت فعال: ۱ ثانیه (تا وقتی داده واقعاً عوض می‌شود)؛
   حالت بی‌کار: عقب‌نشینی نمایی تا ۶۰ ثانیه + jitter تصادفی.
   هر تغییر محلی یا بازگشت شبکه، زمان‌بند را فوراً به حالت فعال برمی‌گرداند. */
const LIVE_MS = 1000;
const LIVE_MAX_MS = 60_000;
const LIVE_BACKOFF = 1.6;
const LIVE_JITTER = 0.25;
let liveIdle = 0;
let liveTimer = null;
let liveBusy = false;
let liveServerRev = null;
const liveState = { at: null, changes: 0, error: null };

/* «فرزندان من» برای ولی — دادهٔ گوشی فقط فرزندان همان ولی را می‌آورد
   (data/person/<id>.json → children)، پس همان‌جا پیوند والد ساخته می‌شود
   تا همهٔ صفحه‌های ولی (خانه، مرخصی، پرونده) درست کار کنند.
   فهرستِ `children` مرجع است، نه فقط «افزودن»: اگر مدرسه پیوند ولی را لغو
   کند یا حساب دانش‌آموز پاک شود، همان فهرست کوتاه‌تر (یا خالی) برمی‌گردد و
   پیوندِ ساختگیِ فرزندِ رفته باید از این دستگاه برود — وگرنه ولی هنوز
   نام/پرونده/مرخصیِ دانش‌آموزی را می‌دید که دیگر به او وصل نیست.
   فقط پیوندهای ساختگیِ همین دستگاه (`_local`، شناسهٔ منفی) پاک می‌شوند؛
   پیوندهای واقعیِ سرور (شناسهٔ مثبت) دست‌نخورده می‌مانند و اگر فیلد
   `children` اصلاً نیامده باشد (undefined) هیچ داوری‌ای نمی‌کنیم. */
function applyChildren(children) {
  if (!Array.isArray(children)) return false;
  const me = S.user && S.user.id != null ? Number(S.user.id) : null;
  if (me == null) return false;
  if (!S.data.users) S.data.users = new Map();
  if (!S.data.parent_links) S.data.parent_links = new Map();
  let changed = false;
  const keep = new Set();
  for (const child of children) {
    if (!child || child.id == null) continue;
    const id = Number(child.id);
    keep.add(id);
    if (!S.data.users.has(id)) { S.data.users.set(id, Object.assign({ role: 'student' }, child)); changed = true; }
    const linkId = -(id);   /* شناسهٔ محلی پایدار و منفی: با سرور تعارض ندارد */
    if (!S.data.parent_links.has(linkId)) {
      S.data.parent_links.set(linkId, { id: linkId, parent_id: me, student_id: id, _local: true });
      changed = true;
    }
  }
  for (const link of [...S.data.parent_links.values()]) {
    if (!link || !link._local) continue;
    if (Number(link.parent_id) !== me) continue;
    if (keep.has(Number(link.student_id))) continue;
    S.data.parent_links.delete(Number(link.id));
    changed = true;
  }
  return changed;
}

function applyPulled(data) {
  if (!data || data.missing) return false;
  let changed = false;
  for (const c of Object.keys(data.collections || {})) {
    if (!S.data[c]) S.data[c] = new Map();
    for (const r of data.collections[c] || []) {
      const id = Number(r.id);
      const prev = S.data[c].get(id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(r)) changed = true;
      S.data[c].set(id, r);
    }
  }
  if (data.school) {
    S.server.school = data.school;
    S.data.schools = new Map([[1, Object.assign({ id: 1 }, data.school)]]);
  }
  if (data.me && S.user) S.user = Object.assign({}, S.user, data.me);
  if (applyChildren(data.children)) changed = true;
  if (data.at) S.lastSync = data.at;
  return changed;
}

async function liveTick() {
  if (liveBusy) return;
  if (!S.user || !S.role) return;
  if (typeof document !== 'undefined' && document.hidden) return;  /* صفحه در پس‌زمینه: بی‌دلیل باتری/داده نسوزد */
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  liveBusy = true;
  try {
    /* ۱) ثبت‌های خودمان بی‌درنگ بروند */
    if (S.queue.length) await flushQueue();

    if (PHONE_MODE) {
      const r = await window.PayeshPhone.readRev();
      if (!r || !r.ok) { liveState.error = (r && r.error) || 'net'; return; }
      const seenRev = localStorage.getItem('payesh.live.rev') || '';
      const seenCore = localStorage.getItem('payesh.live.core') || '';
      const seenPersons = localStorage.getItem('payesh.live.persons') || '';
      const first = !seenRev;
      const coreChanged = !!r.core && r.core !== seenCore;
      const personsChanged = !!r.persons && r.persons !== seenPersons;
      if (r.rev && (r.rev !== seenRev)) {
        localStorage.setItem('payesh.live.rev', r.rev);
        if (first || coreChanged || personsChanged) {
          if (r.core) localStorage.setItem('payesh.live.core', r.core);
          if (r.persons) localStorage.setItem('payesh.live.persons', r.persons);
          const data = await window.PayeshPhone.pullData(S.user);
          if (applyPulled(data)) {
            liveState.changes++;
            saveCache();
            render();
            if (!first) toast('اطلاعات تازه شد', 'ok');
          } else if (data && !data.missing) saveCache();
        } else {
          render();
        }
      }
      liveState.at = new Date().toISOString();
      liveState.error = null;
    } else {
      /* ردیف ۱۷۷: اگر جریان رویداد وصل است، تا خبرِ «تغییر» نیامده هیچ درخواستی نمی‌رود؛
         با خبر، فقط تغییرهای بعد از مکان‌نما (pullAll = delta + ETag) گرفته می‌شود.
         نگاه به ‎/api/live/rev‎ فقط وقتی جریان وصل نیست یا هر ۵ دقیقه یک‌بار (تور ایمنی). */
      if (liveEvents && liveEvents.ok) {
        const safety = Date.now() - liveSafetyAt > LIVE_SAFETY_MS;
        if (!livePending && !safety) { liveState.at = new Date().toISOString(); liveState.error = null; return; }
        if (livePending) {
          livePending = false;
          liveSafetyAt = Date.now();
          const changedAny = await pullAll();
          await loadOutbox(true).catch(() => {});
          saveCache();
          render();
          if (changedAny !== false) liveState.changes++;
          liveState.at = new Date().toISOString();
          liveState.error = null;
          return;
        }
        liveSafetyAt = Date.now();
      }
      const r = await api('/api/live/rev', { noAuthRedirect: true });
      if (!r || !r.ok) return;
      if (liveServerRev === null) { liveServerRev = r.rev; }
      else if (r.rev !== liveServerRev) {
        liveServerRev = r.rev;
        await pullAll();
        await loadOutbox(true).catch(() => {});
        saveCache();
        render();
        liveState.changes++;
      }
      liveState.at = new Date().toISOString();
      liveState.error = null;
    }
  } catch (e) {
    liveState.error = String((e && e.message) || e).slice(0, 120);
  } finally {
    liveBusy = false;
  }
}

/* سیاست در ماژول مشترکِ قابل‌آزمون است (tests/sync-cost-42.js آن را می‌سنجد) */
function liveDelayMs() {
  const S2 = globalThis.PayeshSchedule;
  if (S2) return S2.liveDelay(liveIdle, null, { activeMs: LIVE_MS, maxMs: LIVE_MAX_MS, backoff: LIVE_BACKOFF, jitter: LIVE_JITTER });
  const base = Math.min(LIVE_MS * Math.pow(LIVE_BACKOFF, liveIdle), LIVE_MAX_MS);
  return Math.max(250, Math.round(base * (1 + (Math.random() * 2 - 1) * LIVE_JITTER)));
}
function scheduleLive(ms) {
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = setTimeout(liveLoop, ms);
}
function liveLoop() {
  const before = liveState.changes;
  Promise.resolve().then(liveTick).catch(() => {}).then(() => {
    liveIdle = liveState.changes > before ? 0 : Math.min(liveIdle + 1, 20);
    /* ردیف ۱۷۷: صفحهٔ پنهان ⇒ هیچ زمان‌بندی (بازگشت به صفحه liveKick می‌زند) */
    if (typeof document !== 'undefined' && document.hidden) { stopLive(); return; }
    scheduleLive(liveEvents && liveEvents.ok ? LIVE_SAFETY_MS : liveDelayMs());
  });
}
function startLive() {
  openLiveEvents();
  if (liveTimer) return;
  scheduleLive(400);
}
function stopLive() {
  if (liveTimer) clearTimeout(liveTimer); liveTimer = null;
  /* ردیف ۲۲۹: تایمر تجمیعِ معلق هم خاموش شود تا پس از توقف، pull ناگهانی نرود */
  if (liveChangeCoalesce) { clearTimeout(liveChangeCoalesce); liveChangeCoalesce = null; }
}

/* ═══ ردیف ۱۷۷: «انتشار/اشتراک» — خبرِ تغییر از سرور (SSE روی fetch، چون EventSource
   سرآیند Authorization نمی‌فرستد). سرور فقط وقتی چیزی نوشته شد می‌گوید «کدام بخش»؛
   در بیکاری هیچ بایتی جابه‌جا نمی‌شود (جز یک «:» هر ۴۵ ثانیه برای زنده ماندن اتصال). ═══ */
const LIVE_SAFETY_MS = 5 * 60_000;
/* ردیف ۲۲۹: پنجرهٔ تجمیع خبرهای تغییر SSE — چند خبر پشت‌سرهم، یک pull */
const LIVE_CHANGE_COALESCE_MS = 250;
let liveChangeCoalesce = null;
let liveEvents = null;          /* { ctrl, ok, seq } — اتصال جاری */
let livePending = false;        /* خبر تغییر آمده و هنوز گرفته نشده */
let liveSafetyAt = Date.now();
let liveEventsFails = 0;
let liveEventsRetry = null;
function liveEventsSupported() {
  return !PHONE_MODE && typeof fetch === 'function' && typeof TextDecoder !== 'undefined' &&
    typeof AbortController !== 'undefined' && typeof ReadableStream !== 'undefined';
}
function closeLiveEvents() {
  if (liveEventsRetry) { clearTimeout(liveEventsRetry); liveEventsRetry = null; }
  /* ردیف ۲۲۹ (پیشنهاد بازبینی مستقل): تایمر تجمیعِ معلق هم اینجا دفاعی
     خاموش می‌شود — امروز هر دو فراخوانی با stopLive جفت است، ولی این
     پاک‌سازی یک‌خطی مسیر آینده را ایمن نگه می‌دارد. */
  if (liveChangeCoalesce) { clearTimeout(liveChangeCoalesce); liveChangeCoalesce = null; }
  const cur = liveEvents;
  liveEvents = null;
  if (cur) { cur.ok = false; try { cur.ctrl.abort(); } catch (e) { /* noop */ } }
}
function onLiveEvent(me, ev, d) {
  if (d && d.seq != null) { me.seq = Number(d.seq) || 0; try { localStorage.setItem('payesh.live.seq', String(me.seq)); } catch (e) { /* noop */ } }
  if (ev === 'hello') {
    me.ok = true;
    liveEventsFails = 0;
    liveState.events = true;
    if (d && d.missed) { livePending = true; liveKick(); }
    else scheduleLive(LIVE_SAFETY_MS);       /* وصل شدیم: دیگر چیزی برای پرسیدن نیست */
  } else if (ev === 'change') {
    livePending = true;
    /* ردیف ۲۲۹ (بازبینی عملکرد §۳ — گام «تجمیع درخواست‌های یک دستگاه»): چند
       خبرِ تغییر پشت‌سرهم (بورستِ چند مجموعه در پنجره‌های ۱۵۰ms سرور) به‌جای
       پول‌های جدا، در پنجرهٔ کوتاه ۲۵۰ms یکی می‌شوند. بی‌خطر است: pull
       مکان‌نمایی و بی‌حالت است و هیچ خبری گم نمی‌شود — فقط همان پول، کمی دیرتر
       (تا ۲۵۰ms) و یک‌بار می‌رود. کلیدهای مستقیم (بازگشت به صفحه، hello.missed،
       syncNow) همچنان بی‌درنگ‌اند. */
    if (liveChangeCoalesce) return;
    liveChangeCoalesce = setTimeout(() => {
      liveChangeCoalesce = null;
      liveKick();
    }, LIVE_CHANGE_COALESCE_MS);
  }
}
async function openLiveEvents() {
  if (liveEvents || !liveEventsSupported() || !S.session || !S.user) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const ctrl = new AbortController();
  const me = { ctrl, ok: false, seq: Number(localStorage.getItem('payesh.live.seq') || 0) || 0 };
  liveEvents = me;
  try {
    const res = await fetch(apiUrl('/api/v1/events?since=' + me.seq), {
      headers: { authorization: 'Bearer ' + S.session, accept: 'text/event-stream' }, cache: 'no-store', signal: ctrl.signal,
    });
    if (!res.ok || !res.body || typeof res.body.getReader !== 'function') throw new Error('events_' + res.status);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (block.match(/^event: (.*)$/m) || [])[1];
        if (!ev) continue;
        let d = {};
        try { d = JSON.parse((block.match(/^data: (.*)$/m) || [])[1] || '{}'); } catch (e) { d = {}; }
        onLiveEvent(me, ev, d);
      }
    }
  } catch (e) { /* قطع شد یا پشتیبانی نشد ⇒ برگشت به پرسیدن تطبیقی */ }
  const aborted = ctrl.signal.aborted;
  if (liveEvents === me) liveEvents = null;
  me.ok = false;
  liveState.events = false;
  if (aborted || !S.session) return;
  /* برگشت با تأخیر رو به رشد (۵ث، ۱۰ث، … تا ۵ دقیقه) و تا آن موقع همان پرسیدن تطبیقی */
  liveEventsFails = Math.min(liveEventsFails + 1, 8);
  const wait = Math.min(LIVE_SAFETY_MS, 5000 * Math.pow(2, liveEventsFails - 1));
  liveKick();
  liveEventsRetry = setTimeout(() => { liveEventsRetry = null; openLiveEvents(); }, wait);
}
function liveKick() { liveIdle = 0; scheduleLive(0); }
/* ردیف ۴۲ — «۱ ثانیه» جایی که معنا دارد: هر تعامل کاربر نردبان بی‌کاری را صفر
   می‌کند و زمان‌بند به ۱ ثانیه برمی‌گردد (بدون شلیک درخواست به‌ازای هر کلید). */
function liveTouch() {
  if (liveIdle === 0) return;
  liveIdle = 0;
  scheduleLive(LIVE_MS);
}
if (typeof document !== 'undefined' && document.addEventListener) {
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => {
    document.addEventListener(ev, () => { if (S.session) liveTouch(); }, { passive: true, capture: true });
  });
}

/* ── نوشتن محلی + صف ───────────────────────────────────────────── */
function putLocal(collection, row, { sync = true } = {}) {
  if (!S.data[collection]) S.data[collection] = new Map();
  /* F‑01: هیچ رمز خامی در حافظهٔ محلی/کش نمی‌ماند */
  if (row && typeof row === 'object') { delete row.password_plain; delete row.password_enc; }
  let id = Number(row.id);
  if (!id) { id = S.tempId--; row.id = id; row._version = 0; }
  const existing = S.data[collection].get(id);
  row._version = existing ? existing._version : (row._version || 0);
  S.data[collection].set(id, row);
  if (sync) {
    enqueueOp({
      uid: uid(), collection, type: 'put', id: id > 0 ? id : undefined,
      localId: id < 0 ? id : undefined, data: Object.assign({}, row), base_version: row._version || 0,
      at: new Date().toISOString(),
    });
  }
  return row;
}
function removeLocal(collection, id, { sync = true } = {}) {
  const m = S.data[collection];
  if (m) m.delete(Number(id));
  /* هر عملیاتِ در انتظار برای همین ردیف هم باید برود؛ وگرنه ردیفی که
     آفلاین ساخته و بعد حذف شده، با اولین همگام‌سازی برمی‌گردد. */
  const numId = Number(id);
  try {
    if (Array.isArray(S.queue) && S.queue.length) {
      const before = S.queue.length;
      S.queue = S.queue.filter(op => !(op.collection === collection && (Number(op.id) === numId || Number(op.localId) === numId)));
      if (S.queue.length !== before) saveQueue();
    }
  } catch (e) { /* بی‌صدا */ }
  if (sync && numId > 0) {
    enqueueOp({ uid: uid(), collection, type: 'del', id: numId, at: new Date().toISOString() });
  }
  return true;
}

/* ── حذف کاربر: در همه حالت‌ها کار می‌کند ─────────────────────────────
   اگر سیستم مدرسه هست، مستقیم حذف می‌شود؛ اگر نبود یا پاسخ نداد، از مسیر
   صف (که همهٔ نسخه‌ها دارند) حذف می‌شود و روی گوشی هم فقط محلی پاک
   می‌شود. هیچ‌وقت «حذف نشد» به کاربر نشان نمی‌دهیم. */
async function deleteUserEverywhere(id) {
  const nid = Number(id);
  if (!PHONE_MODE) {
    try { await api('/api/admin/users/' + nid, { method: 'DELETE' }); }
    catch (e) { /* مسیر صف جایگزین است */ }
  }
  removeLocal('users', nid);
  if (S.data && S.data.users) S.data.users.delete(nid);
  return true;
}

/* ارقام فارسی/عربی و فاصله‌ها را به رقم انگلیسی تبدیل می‌کند
   (باگ مهم: شمارهٔ همراه با ارقام فارسی ذخیره نمی‌شد و ورود شکست می‌خورد) */
function digitsOnly(v) {
  return String(v == null ? '' : v)
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[^\d]/g, '');
}

/* شمارهٔ همراه: هر شکلی را به ۱۱ رقم «09…» برمی‌گرداند.
   اکسل و آدم‌ها صفرِ اول را جا می‌اندازند (9123456789) — همان را
   خودکار کامل می‌کنیم تا نام کاربری هیچ‌وقت ناقص ذخیره نشود. */
function mobile11(v) {
  let d = digitsOnly(v);
  if (!d) return '';
  if (/^0098/.test(d)) d = d.slice(4);
  else if (/^98/.test(d) && d.length >= 12) d = d.slice(2);
  if (/^9\d{9}$/.test(d)) return '0' + d;
  if (/^989\d{9}$/.test(d)) return '0' + d.slice(2);
  return d;
}

/* ── کاربر و نشست ───────────────────────────────────────────────── */
function saveSession(token) { S.session = token; localStorage.setItem('payesh.session', token); }
function saveDevice(token) { S.deviceToken = token; localStorage.setItem('payesh.device', token); }

function lockApp() {
  S.session = ''; localStorage.removeItem('payesh.session');
  S.user = null; S.role = null;
  /* ردیف ۷۴ وب: دادهٔ درون‌حافظه به کاربرِ خروج‌کرده تعلق دارد — با قفل،
     از دید می‌رود (ورود بعدی، کش یا pull تازه را می‌آورد) */
  S.data = {};
  /* ردیف ۴۴: با قفل‌شدن، کلید از حافظه می‌رود و کش تا ورود بعدی خواندنی نیست */
  if (_secure) { try { _secure.lock(); } catch (e) { /* noop */ } }
  stopLive();
  closeLiveEvents();
  renderLock();
}

/* ابطال دستگاه از طرف سرور (دستگاه گم‌شده / نشست باطل‌شده) ⇒
   W2 نابودی کلید + W3 پاک‌سازی محلی، و هیچ ACK کاذبی در کار نیست. */
async function handleDeviceRevoked(reason = 'device_revoked') {
  let evidence = null;
  try {
    const sc = await secureCache();
    if (sc) evidence = await sc.handleRevocation({ reason });
  } catch (e) { evidence = { wiped: false, reason, error: String((e && e.message) || e) }; }
  S.deviceToken = ''; try { localStorage.removeItem('payesh.device'); } catch (e) { /* noop */ }
  S.session = ''; try { localStorage.removeItem('payesh.session'); } catch (e) { /* noop */ }
  /* ردیف ۷۴ وب: ابطال دستگاه، ادعای مالک وضعیت را هم باطل می‌کند */
  try { localStorage.removeItem('payesh.state.owner'); localStorage.removeItem('payesh.state.blocked'); } catch (e) { /* noop */ }
  _stateBlocked = false;
  try { await idbDelete('data'); } catch (e) { /* noop */ }
  try { localStorage.removeItem('payesh.cache.data'); } catch (e) { /* noop */ }
  try { localStorage.removeItem('payesh.lastuser'); } catch (e) { /* noop */ }
  _secure = null; _secureKey = '';
  return evidence || { wiped: true, reason, key_destroyed: true };
}

async function doSetup(form) {
  const pass = String(form.password.value || '');
  const pass2 = String(form.password2.value || '');
  const body = {
    school_name: form.school_name.value.trim(),
    manager_name: form.manager_name.value.trim(),
    phone: digitsOnly(form.phone.value),
    password: pass,
    school_type: form.school_type.value,
    school_year: form.school_year.value.trim(),
  };
  if (body.phone.length !== 11) return toast('شمارهٔ همراه باید ۱۱ رقم باشد', 'err');
  if (pass.length < 4) return toast('رمز عبور حداقل ۴ نویسه باشد', 'err');
  if (pass !== pass2) return toast('رمز عبور و تکرارش یکی نیست', 'err');

  try {
    const r = await api('/api/setup', { method: 'POST', body });
    saveDevice(r.device_token);
    saveSession(r.session.token);
    localStorage.setItem('payesh.authmode', 'password');
    localStorage.setItem('payesh.lastname', body.manager_name);
    S.user = r.user; S.role = r.user.role;
    toast('مدرسه ساخته شد — از این پس با شمارهٔ همراه و رمز عبور وارد می‌شوید', 'ok');
    await start();
  } catch (e) { toast('راه‌اندازی ناموفق: ' + e.message, 'err'); }
}

/* نجاتِ مدیر روی خودِ رایانهٔ مدرسه: ساختن شماره + رمز وقتی حساب مدیر رمز ندارد */
async function doClaim(form) {
  if (!form) return;
  const phone = digitsOnly(form.phone.value);
  const password = String(form.password.value || '');
  if (phone.length !== 11) return toast('شمارهٔ همراه باید ۱۱ رقم باشد', 'err');
  if (password.length < 4) return toast('رمز عبور حداقل ۴ نویسه باشد', 'err');
  try {
    const r = await api('/api/auth/claim', { method: 'POST', body: { phone, password } });
    if (r.device_token) saveDevice(r.device_token);
    if (r.session && r.session.token) saveSession(r.session.token);
    localStorage.setItem('payesh.authmode', 'password');
    localStorage.setItem('payesh.lastname', (r.user && r.user.name) || '');
    S.user = r.user || S.user; S.role = (r.user && r.user.role) || S.role;
    toast('رمز ساخته شد');
    await start();
  } catch (e) {
    toast(/local_only/.test(e.message) ? 'این کار فقط از رایانهٔ خود مدرسه ممکن است' : 'ثبت نشد: ' + e.message, 'err');
  }
}

/* ردیف ۱۴۵/۱۴۶: نام کاربری لاتینِ مدیری که مالک ساخته (یا درخواست ثبت‌نامش تأیید شده) هم
   پذیرفته است؛ همان قاعدهٔ server/auth.js و برنامهٔ بومی (LanServerRules.loginProblem). */
/* ردیف ۱۶۶: نام کاربری ۳ تا ۳۲ نویسه از حرف انگلیسی، رقم و . _ - @ (فقط‌رقم هم درست است) */
const LOGIN_USERNAME_RE = /^[a-z0-9._@-]{3,32}$/;
function loginValue(v) {
  const raw = String(v == null ? '' : v).trim();
  return /[A-Za-z]/.test(raw) ? raw.toLowerCase() : digitsOnly(raw);
}

async function doLogin(form) {
  const phone = loginValue(form.phone.value);
  const password = String(form.password.value || '');
  if (/[a-z]/.test(phone)) {
    if (!LOGIN_USERNAME_RE.test(phone)) {
      return toast('نام کاربری ۳ تا ۳۲ نویسه از حرف انگلیسی، رقم و . _ - @ است', 'err');
    }
  } else if (!/^\d{3,32}$/.test(phone)) {
    /* ردیف ۱۶۶: نام کاربریِ رقمی (مثلاً همراه)، همراه ۱۱ رقم یا کد ملی ۱۰ رقم */
    return toast('نام کاربری، شمارهٔ همراه یا کد ملی را درست بنویسید', 'err');
  }
  if (!password) return toast('رمز عبور را وارد کنید', 'err');
  try {
    const r = await api('/api/auth/login', { method: 'POST', body: { phone, password, platform: 'web' } });
    saveDevice(r.device_token);
    saveSession(r.session.token);
    /* ردیف ۱۹۷ (F16): رمز اولیه ⇒ اول رمز تازه (رمز تایپ‌شده فقط در حافظهٔ همین صفحه) */
    S.mustChange = !!r.must_change; S.loginPw = r.must_change ? password : '';
    localStorage.setItem('payesh.authmode', 'password');
    localStorage.setItem('payesh.lastname', (r.user && r.user.name) || '');
    S.user = r.user; S.role = r.user.role;
    await start();
  } catch (e) {
    const em = String((e && e.message) || '');
    if (/no_password/.test(em)) return toast('این حساب هنوز رمز ندارد — مدیر باید از «کاربران ← ویرایش» یک رمز بسازد', 'err');
    if (/bad_credentials/.test(em)) return toast('نام کاربری (شمارهٔ همراه، کد ملی یا نام کاربری مدیر) یا رمز درست نیست', 'err');
    toast('ورود ناموفق: ' + em, 'err');
  }
}

/* ── ورود بدون سرور: همان شماره+رمزی که مدیر تعریف کرده ───────────── */
/* نسخهٔ قابل‌بررسی رمز (PBKDF2) — روی گوشی ساخته می‌شود و همان روی سرور
   به‌عنوان رمز ذخیره می‌شود؛ پس رمز هیچ‌جا به‌صورت متن نمی‌ماند. */
function makeVerifier(plain) {
  const iter = 150000;
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join('');
  const hash = window.PayeshHash.hex(window.PayeshHash.pbkdf2(String(plain), salt, iter, 32));
  return 'pbkdf2$' + iter + '$' + salt + '$' + hash;
}

async function doPhoneLogin(f) {
  const phone = digitsOnly(f.phone.value);
  const password = String(f.password.value || '');
  if (phone.length !== 11 && phone.length !== 10) {
    return toast('شمارهٔ همراه ۱۱ رقم است و کد ملی ۱۰ رقم — دوباره بنویسید', 'err');
  }
  if (!password) return toast('رمز عبور را وارد کنید', 'err');
  const el = f.password;
  const form = (el && el.closest && el.closest('form')) || null;
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  if (btn) { btn.disabled = true; btn.textContent = 'در حال بررسی…'; }
  try {
    /* اگر سیستم مدرسه در دسترس باشد (شبکهٔ مدرسه یا آدرس عمومی)، نشانی
       حافظه را از آن یاد می‌گیریم و نگه می‌داریم؛ بعد در خانه هم کار می‌کند. */
    const learnBase = API_BASE || (/^https?:/.test(location.protocol) ? location.origin : '');
    if (learnBase) {
      await Promise.race([
        window.PayeshPhone.learnFromServer(learnBase),
        new Promise(res => setTimeout(res, 2500)),
      ]);
    }
    const r = await window.PayeshPhone.login(phone, password);
    if (!r.ok) {
      const map = {
        bad_credentials: 'نام کاربری (شمارهٔ همراه، کد ملی یا نام کاربری مدیر) یا رمز درست نیست',
        no_password: 'این حساب هنوز رمز ندارد — از مدیر بخواهید رمز بسازد',
        not_registered: 'این شماره/کد ملی در مدرسه ثبت نشده — از مدیر بخواهید حساب بسازد (و یک‌بار با سیستم مدرسه همگام شود)',
        user_inactive: 'حساب غیرفعال است',
        bad_phone: 'شمارهٔ همراه ۱۱ رقم و کد ملی ۱۰ رقم است — دوباره بنویسید',
        bad_password: 'رمز عبور خیلی کوتاه است',
        net: 'به حافظهٔ مدرسه نرسیدیم — اینترنت گوشی را بررسی کنید و دوباره بزنید',
        cors: 'حافظهٔ مدرسه هنوز اجازهٔ خواندن به برنامه نداده — یک‌بار در سیستم مدرسه، «حافظهٔ ابری ← تنظیم خودکار CORS» را بزنید',
        denied: 'دسترسی به حافظهٔ مدرسه باز نیست — در سیستم مدرسه «حافظهٔ ابری ← تنظیم خودکار CORS» را بزنید',
        no_bucket: 'حافظهٔ مدرسه هنوز ساخته نشده — یک‌بار با سیستم مدرسه همگام شوید',
        no_config: 'برنامه بدون تنظیم حافظه ساخته شده — نسخهٔ تازه را نصب کنید',
      };
      toast(map[r.error] || ('ورود ناموفق: ' + r.error), 'err');
      /* اگر به حافظه نرسیدیم، همان‌جا خودمان بررسی می‌کنیم و می‌گوییم کجا گیر است */
      if (r.error === 'net' || r.error === 'cors' || r.error === 'denied') {
        const box = document.getElementById('diag-out');
        if (box) {
          box.innerHTML = '<div class="muted">در حال بررسی اتصال…</div>';
          try {
            const steps = await window.PayeshPhone.diagnose(phone);
            box.innerHTML = steps.map(st => `<div>${st.ok ? '✅' : '❌'} ${st.text}${st.detail ? ' — <span class="ltr small">' + String(st.detail).replace(/[<>&]/g, '') + '</span>' : ''}</div>`).join('');
          } catch (e) { box.innerHTML = ''; }
        }
      }
      return;
    }
    await enterPhone(r.user);
  } catch (e) {
    toast('ورود ناموفق: ' + (e.message || e), 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'ورود'; }
  }
}

/* بالا آوردن کل برنامه از دادهٔ صندوقچه، با نقشِ همان کاربر */
async function enterPhone(user) {
  PHONE_MODE = true;
  S.server = Object.assign({}, S.server, { version: CLIENT_VERSION });
  S.session = 'phone';            /* نشست محلی؛ هیچ سروری در کار نیست */
  S.user = user; S.role = user.role;
  S.offline = true;
  S.boot = Object.assign({}, S.boot || {}, { user, role: user.role });
  S.creds = {};   /* روی گوشی رمزها نمایش داده نمی‌شوند */
  S.server = Object.assign({}, S.server, { ok: false, offline: true, setupDone: true, school: S.server.school || null });
  /* ردیف ۷۴ وب در حالت گوشی هم — ادعا پیش از هر pull/flush و با مدیریت
     نتیجه: با بلاک، صفحهٔ قفل و هیچ صف‌کشی‌ای به صندوقچهٔ این پیکربندی. */
  const claim = await claimClientState(stateOwnerTag(S.server.school, S.user));
  if (claim === 'blocked') {
    toast('روی این دستگاه ثبت‌های ارسال‌نشدهٔ کاربر دیگری هست — آن کاربر باید یک بار وارد شود تا ارسال شوند', 'err');
    S.user = null; S.role = null; S.session = ''; S.data = {};
    renderLock();
    return;
  }
  toast('در حال آوردن اطلاعات…');
  let data = null;
  try { data = await window.PayeshPhone.pullData(user); } catch (e) { data = null; }
  if (data) {
    S.data = {};
    for (const c of Object.keys(data.collections || {})) {
      S.data[c] = new Map((data.collections[c] || []).map(r => [Number(r.id), r]));
    }
    if (data.school) {
      S.server.school = data.school;
      S.data.schools = new Map([[1, Object.assign({ id: 1 }, data.school)]]);
    }
    /* ولی: فرزندانش از پروندهٔ خودش ساخته می‌شوند (نه از جدول parent_links
       که روی گوشی وجود ندارد) */
    if (data.me) S.user = Object.assign({}, S.user, data.me);
    applyChildren(data.children);
    S.lastSync = data.at || null;
    saveCache();
  } else {
    const cached = await cacheRead();
    if (cached) {
      S.data = {};
      for (const c of Object.keys(cached)) S.data[c] = new Map((cached[c] || []).map(r => [Number(r.id), r]));
    }
  }
  try { localStorage.setItem('payesh.lastuser', JSON.stringify({ user, role: user.role, version: CLIENT_VERSION, school: S.server.school })); } catch (e) { /* noop */ }
  routeFromHash();
  render();
  scheduleSync();
  startLive();                   /* تازه‌سازی تطبیقی: ۱ ثانیه در حالت فعال، عقب‌نشینی در بی‌کاری (ردیف ۴۲) */
  toast('خوش آمدید ' + (user.name || ''), 'ok');
}

async function doPair(form) {
  return pairWithCode(String(form.code.value || ''));
}

async function pairWithCode(raw) {
  const code = String(raw || '').replace(/[^0-9A-Za-z]/g, '').trim();
  if (code.length < 4) return toast('کد پیوند را کامل بنویسید', 'err');
  try {
    const r = await api('/api/auth/pair', { method: 'POST', body: { code, platform: platformName(), name: deviceName() } });
    saveDevice(r.device_token);
    saveSession(r.session.token);
    S.user = r.user; S.role = r.user.role;
    await start();
  } catch (e) {
    const map = { bad_code: 'کد پیوند نامعتبر است — کد را کامل و درست وارد کنید', code_revoked: 'این کد باطل شده — مدیر کد تازه ساخته است؛ کارت تازه را بگیرید', code_used: 'این کد باطل شده — از مدیر کد تازه بگیرید', code_expired: 'کد منقضی شده — از مدیر کد تازه بگیرید', user_inactive: 'حساب غیرفعال است' };
    toast(map[e.message] || 'ورود ناموفق: ' + e.message, 'err');
  }
}

async function doTransfer(form) {
  const code = form.code.value.trim();
  const password = String((form.password && form.password.value) || '');
  try {
    const r = await api('/api/auth/transfer/redeem', { method: 'POST', body: { code, password, platform: platformName(), name: deviceName() } });
    saveDevice(r.device_token);
    saveSession(r.session.token);
    S.user = r.user; S.role = r.user.role;
    go('home');
    await start();
  } catch (e) {
    const map = { bad_code: 'کد انتقال نامعتبر است', code_revoked: 'این کد باطل شده', code_used: 'این کد باطل شده', code_expired: 'کد انتقال منقضی شده', bad_password: 'رمز عبور درست نیست' };
    toast(map[e.message] || 'انتقال ناموفق: ' + e.message, 'err');
  }
}

async function doUnlock(form) {
  const field = form.password || form.querySelector('input[type="password"]');
  const body = { device_token: currentDeviceToken(), password: String((field && field.value) || '') };
  try {
    const r = await api('/api/auth/unlock', { method: 'POST', body });
    saveSession(r.session.token);
    S.mustChange = !!r.must_change; S.loginPw = r.must_change ? body.password : '';
    S.user = r.user; S.role = r.user.role;
    await start();
  } catch (e) {
    if (e.message === 'device_unknown' || e.message === 'user_inactive' || e.message === 'bad_device') {
      localStorage.removeItem('payesh.device');
      S.deviceToken = '';
      toast('این دستگاه ثبت نشده — دوباره وارد شوید', 'err');
      renderPair();
      return;
    }
    if (e.message === 'no_password') {
      S.unlockMode = 'password'; toast('برای این حساب رمز عبور تنظیم نشده — از مدیر بخواهید رمز بگذارد', 'err');
      renderLock(); return;
    }
    if (e.message === 'locked') { toast('چند بار اشتباه زدید — ۱۰ دقیقه صبر کنید', 'err'); return; }
    toast('رمز عبور نادرست است', 'err');
    if (field) { field.value = ''; field.focus(); }
  }
}

/* QR روی کارت پیوند در مرورگر باز می‌شود؛ اگر برنامه نصب باشد همان
   اسکن باید مستقیم کاربر را داخل برنامه ببرد. یک‌بار و فقط یک‌بار تلاش
   می‌کنیم و اگر برنامه باز نشد، صفحهٔ راهنما با دکمهٔ بزرگ می‌ماند. */
function maybeOpenInstalledApp() {
  const code = pairCodeFromHash();
  if (!code) return;
  if (typeof window !== 'undefined' && window.PAYESH_BUNDLED === true) return;  /* داخل خود برنامه‌ایم */
  if (S.deviceToken || S.session) return;
  if (!/Android/i.test(navigator.userAgent || '')) return;                       /* payesh:// فقط روی اندروید */
  const key = 'payesh.deeplink.' + code;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { /* noop */ }
  setTimeout(() => {
    try { location.href = pairDeepLink(code); } catch (e) { /* مرورگر اجازه نداد؛ دکمه می‌ماند */ }
  }, 700);
}

function platformName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  return 'web';
}
function deviceName() {
  const p = platformName();
  return p === 'ios' ? 'آیفون/آیپد' : p === 'android' ? 'گوشی اندروید' : 'مرورگر';
}

/* ── شروع ───────────────────────────────────────────────────────── */
/* ── گزارش تغییرات (ردیف ۱۷۹): پس از هر به‌روزرسانی یک‌بار «چه چیزهایی تازه است؟» ───────
   منبع: RELEASE_NOTES.json ← tools/gen-whats-new-179.mjs (همان متن پنل مالک و اپ مدرسه).
   نسخهٔ دیده‌شده روی همین دستگاه نگه داشته می‌شود؛ اگر چند نسخه جا افتاده باشد همه با هم. */
/* WHATS_NEW:BEGIN — ساخته‌شده با tools/gen-whats-new-179.mjs؛ دستی ویرایش نکنید */
const WHATS_NEW = [{"v":"1.3.15","n":["در نسخهٔ وب، هنگام کندی عملیات قفل دکمه تا دریافت نتیجه حفظ می‌شود تا درخواست ناخواسته تکرار نشود؛ پس از موفقیت یا خطا، امکان اقدام دوباره بازمی‌گردد."]},{"v":"1.3.14","n":["مقطع پیش‌دبستانی کامل شد: در ساختار مدرسه، کلاس‌ها، برنامهٔ هفتگی و واردسازی، پیش‌دبستانی اول و دوم شناسهٔ مستقل دارند (کد پایهٔ منفی −۱/−۲) تا با «اول» و «دوم» اشتباه نشوند؛ پیش‌دبستانی همیشه کلاس‌محور و توصیفی است و بدون نمرهٔ کمّی، امتحان یا برنامهٔ امتحانات کار می‌کند. نگارش‌های «پیش‌دبستانی/پیش‌دونستی/پیش‌دبستان» همه یک مقطع خوانده می‌شوند.","واردسازی فهرست دانش‌آموزان در مدرسهٔ پیش‌دبستانی درست شد: ستون پایه با نام پیش‌دبستانی شناخته می‌شود و واژهٔ سادهٔ «دوم» دیگر پایهٔ «پیش‌دبستانی دوم» را نمی‌دزدد؛ بلندترین انطباق ملاک است."]},{"v":"1.3.13","n":["تغییر رمز از گوشی مطمئن‌تر شد: اگر در لحظهٔ اعمال، خطای گذرای شبکه رخ دهد، تغییر رمز بی‌سروصدا گم نمی‌شود؛ پاکت حفظ می‌شود، در نخستین فرصت دوباره اعمال می‌شود و نتیجه صریح گزارش می‌شود.","تعارض‌های تکراری دیگر صف را شلوغ نمی‌کند: هر موقعیتِ بازِ تعارض حداکثر سه بار دوباره‌آزموده می‌شود؛ پس از آن با نشانِ «نیازمند تصمیم» می‌ماند، ردیف تکراری ساخته نمی‌شود و فهرست پیوستهٔ داده هم قحطی نمی‌شود."]},{"v":"1.3.12","n":["پایداری صف ابری: خطای موقت خواندن صندوقچه (قطعی، شلوغی سرور) دیگر هیچ پاکتی را حذف یا قرنطینهٔ خالی نمی‌کند؛ پاکت سرجایش می‌ماند تا دور بعد و خطا صریح گزارش می‌شود.","بازیابی مطمئن‌تر: پاکتِ ثبت‌های اعمال‌شده فقط پس از ثبت نشانِ مشترک آزاد می‌شود؛ سرور دیگر یا پایگاه بازگردانی‌شدهٔ قدیمی‌تر ثبت را دوباره اعمال نمی‌کند.","سازگاری نسخه‌ها: رسیدهای نسخه‌های پیشین در تشخیص عملیات تکراری هم پذیرفته می‌شوند و با نخستین تطبیق به قالب نسخه‌دار ارتقا می‌یابند.","سلامت داده: شناسهٔ هدف رکورد بخشی از معنای عملیات است — ثبت تکراری با هدفِ متفاوت به‌صراحت رد می‌شود و محتوای رکورد درست دست‌نخورده می‌ماند.","نویسندهٔ یکتای محکم‌تر: اجارهٔ انتشار با نوشتنِ شرطی صادر می‌شود؛ در نبود پشتیبانی صندوقچه، انتشار بسته می‌ماند یا با مجوز صریح مدیر و با نشانِ آشکار ادامه می‌یابد."]},{"v":"1.3.11","n":["استحکام صف ابری مدرسه: هر ارسال گوشی پاکت یکتای خودش را می‌گیرد؛ ارسال هم‌زمان دیگر ثبتی گم نمی‌کند، پاکت خراب قرنطینه و اعلام می‌شود و سقف صف دیگر چیزی را بی‌سروصدا حذف نمی‌کند.","پیشگیری از تکرار داده: عملیات تکراری با همان شناسه ولی محتوای متفاوت به‌صراحت رد می‌شود و محتوای قبلی دست‌نخورده می‌ماند؛ خطای خواندن نشانِ انجام، هرگز دوباره‌اعمالی نمی‌سازد.","نویسندهٔ یکتای صندوقچه: انتشار و اعمال صف فقط با اجارهٔ معتبر سرور فعال انجام می‌شود و سرور جایگزین پس از انقضا نقش را می‌گیرد؛ بدون هزینهٔ نوشتن اضافی روی صندوقچهٔ نسخه‌بندی‌شده.","پنل مالک: بازیابی صریح اتصال صندوقچه با «کلید پیشین» پس از چرخش کلید؛ هیچ مسیر شکستی دیگر داده را بازنویسی نمی‌کند.","اصلاح اعتبارسنجی کانال دریافت پیوستهٔ داده: checksumها از فایل‌های همان اجرا ساخته، بازخوانی و بایت‌به‌بایت مقایسه می‌شوند."]},{"v":"1.3.10","n":["مهاجرت کامل صندوقچهٔ ابری از آروان به ارائه‌دهندهٔ سازگار با S3 (بک‌بلیز B2) با حفظ کارکرد محلی، آفلاین و مجوز سمت سرور؛ کلیدها همچنان هرگز در کلاینت نیستند.","صداقت چراغ دیتابیس پنل مالک: دادهٔ خراب یا پاکت ناخوانای صندوقچه دیگر «نبود شیء» تلقی نمی‌شود؛ پیام دقیق فارسی نشان داده می‌شود و بازنویسی خودکار انجام نمی‌گیرد.","پاک‌سازی خطاهای آزمون و ابزارها: رفع lint و نگهبان مسیر داده، حذف BOM از ابزارهای شبیه‌سازی و هم‌ترازی مانیفست."]},{"v":"1.3.9","n":["افزایش اطمینان همگام‌سازی: رسید پایدار عملیات تکراری، جداسازی کلید درخواست، حل تعارض یکپارچه، بازیابی ارسال جانبی و جلوگیری از حذف تغییرات فاقد تأیید سرور.","بهبود محاسبهٔ محدودهٔ دسترسی با ابطال فوری پس از تغییر عضویت؛ هشدار روشن در خطای ذخیرهٔ محلی و حفظ نسخهٔ عملیات نیازمند بررسی.","پایداری سرعت در شلوغی: انقضای کش محدودهٔ دسترسی با لرزش تصادفی پخش می‌شود تا هیچ موجی از کاربران هم‌زمان بازسازی و مکث ایجاد نکند."]},{"v":"1.3.8","n":["بهبود اطمینان انتشار و بازیابی: هم‌ترازی هش فایل‌ها با کد نهایی، آزمون خودکار امنیت و کار آفلاین، و کنترل بازیابی پشتیبان؛ اطلاعات و صف‌های ذخیره‌شدهٔ کاربران حفظ می‌شوند."]},{"v":"1.3.7","n":["بهبودهای بیشتر سرعت و سبکی همگام‌سازی: پاسخ «چیزی عوض نشده» سرور حالا با یک پرس‌وجوی سبک ساخته می‌شود و حدود ۲۰ برابر ارزان‌تر از قبل است؛ خبرهای تغییر پشت‌سرهم روی دستگاه در یک پنجرهٔ کوتاه ۲۵۰ میلی‌ثانیه‌ای یکی می‌شوند و به‌جای چند درخواست فقط یکی می‌رود؛ پرس‌وجوهای پرتکرار سرور برای استفادهٔ دوباره آماده نگه داشته می‌شوند و فهرست‌های بزرگ برای «آخرین تغییر» دیگر پیمایش کامل نمی‌شوند."]},{"v":"1.3.6","n":["سرعت بیشتر ثبت گروهی: ثبت دسته‌ای حضور و نمره (بسته‌های همگام‌سازی) حالا در سرور یک‌جا و یکپارچه پایدار می‌شود — در اندازه‌گیری با بار یکسان، زمان هر بستهٔ ۳۰ ردیفی از حدود ۳۰۰ میلی‌ثانیه به حدود ۱۷ میلی‌ثانیه رسید و توقف حلقهٔ رویداد سرور حدود ۱۰ برابر کمتر شد. امنیت و شفافیت دست‌نخورده است: هر ردیف با حسابرسی و نشانِ خودش هم‌زمان ثبت می‌شود، اگر وسط بسته خطایی پیش بیاید هیچ ردیف جزئی ثبت نمی‌ماند و دستگاه همان عملیات را با همان شناسه دوباره می‌فرستد؛ اعلان زندهٔ تغییر هم فقط پس از ثبت پایدار پخش می‌شود.","کاهش فشار سرور در استفادهٔ چند دستگاهی: یادداشت «آخرین دیده‌شدن» هر دستگاه حداکثر هر ۶۰ ثانیه یک‌بار نوشته می‌شود (به‌جای هر درخواست) — خواندن‌های معمول دیگر تبدیل به نوشتن نمی‌شوند و ابطال دستگاه یا نشست همچنان همان لحظه اثر می‌کند.","همگام‌سازی سبک‌تر برای نقش‌های محدود (دبیر/ولی/مشاور): دستگاه نسخهٔ فهرستِ مجاز خودش را به سرور می‌گوید؛ اگر عضویت عوض نشده باشد فهرست دوباره فرستاده نمی‌شود. با تعویض مدرسه یا کاربر روی یک مرورگر، این نسخه هم با بقیهٔ وضعیت پاک می‌شود."]},{"v":"1.3.5","n":["هم‌راستاشدن کارت‌های داشبورد با ستون‌های هم‌اندازه و فاصلهٔ یکسان؛ حفظ چیدمان تک‌ستونه در نمایشگرهای کوچک."]},{"v":"1.3.4","n":["رفع قاطی‌شدن اطلاعات چند مدرسه روی یک مرورگر: وقتی با یک مرورگر به‌ترتیب در چند مدرسه کار شود، دیگر نوشته‌های ارسال‌نشدهٔ مدرسهٔ قبلی به سرور مدرسهٔ بعدی نمی‌رود و شمارش کاربران در «پنل مدیریت» و «کاربران» مثل بقیهٔ داده‌ها فقط از مدرسهٔ خودتان می‌آید؛ اگر روی دستگاه ثبت‌های ارسال‌نشدهٔ کاربر دیگری مانده باشد، برنامه با پیام روشن می‌گوید تا آن کاربر یک‌بار وارد شود."]},{"v":"1.3.3","n":["همگام‌شدن اطلاعات در همهٔ بخش‌ها: ویرایش یا حذف یک کاربر/دانش‌آموز در یک صفحه، همان لحظه در بقیهٔ صفحه‌ها هم دیده می‌شود (حضور، نمره، کارنامه، کاربران).","هنرستان (رشته‌محور): دانش‌آموز بی‌کلاس با «پایه + رشته» در حضور و غیاب، برگهٔ نمره، کارنامهٔ کلاس و فهرست دانش‌آموزان دبیر همه‌جا یکی است.","ویرایش مشخصات ولی، پروندهٔ فرزندش را هم هم‌زمان به‌روز می‌کند؛ حذف دانش‌آموز ردیف‌های وابسته (نمره، حضور، انضباط، مرخصی) را یتیم نمی‌گذارد.","سرور فقط نمره/حضور دانش‌آموزِ همان کلاس یا گروه را می‌پذیرد و با تغییر عضویت، فهرست تازه و حذف عضویت‌های گذشته به دستگاه‌ها می‌رسد."]},{"v":"1.3.2","n":["اصلاح انتشار به‌روزرسانی همهٔ نسخه‌ها، هم‌ترازکردن نسخهٔ اپ‌ها و انتقال ساخت و انتشار به ایجنت‌ها بدون GitHub Actions."]},{"v":"1.3.1","n":["حذف داشبورد کوییک از منوی وب و اپلیکیشن بومی (اندروید و ویندوز) و بازگشت به ظاهر پیش‌فرض."]}];
/* WHATS_NEW:END */
const WN_SEEN = 'payesh.whatsnew.seen';
function wnCmp(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}
/* نسخه‌هایی که باید نشان داده شوند: بعد از «دیده‌شده» تا نسخهٔ در حال اجرا (حداکثر ۵). */
function whatsNewPending(current, seen, list = WHATS_NEW) {
  const upto = list.filter(r => wnCmp(r.v, current) <= 0);
  if (!upto.length) return [];
  if (!seen) return [upto[0]];               /* نخستین اجرا با این قابلیت: فقط آخرین نسخه */
  return upto.filter(r => wnCmp(r.v, seen) > 0).slice(0, 5);
}
function whatsNewHtml(rel, current) {
  /* Row 180 «مینیمال» (طرح ۲، مو به مو): نشان بنفش ۴۰ (گوشهٔ ۱۰)، «به‌روزرسانی شد · نسخهٔ …»،
     عنوان ۱۷، هر تغییر با جعبهٔ آیکن خط‌دار و «عنوان / توضیح»، «فهمیدم» مشکی و پیوند بنفش. */
  const items = [];
  rel.forEach(r => r.n.forEach(t => items.push(t)));
  return `<div class="wn wn-d2">
    <div class="wn-badge" aria-hidden="true">${wnIcon('spark', 22)}</div>
    <div class="wn-v">به‌روزرسانی شد · نسخهٔ <bdi class="ltr">${esc(current)}</bdi></div>
    <h3 class="wn-h">چه چیزهایی تازه است؟</h3>
    <ul class="wn-items">${items.map(t => { const [h, d] = wnParts(t); return `<li><span class="w-ic">${wnIcon(wnKind(t), 18)}</span><div><b>${esc(h)}</b>${d ? `<small>${esc(d)}</small>` : ''}</div></li>`; }).join('')}</ul>
    <button class="btn primary block wn-ok" data-act="modal-close">فهمیدم</button>
    <button type="button" class="wn-all" data-act="whats-new-all">همهٔ تغییرات نسخه‌ها</button>
  </div>`;
}
/* «عنوان — توضیح» / «عنوان: توضیح» ⇒ [عنوان، توضیح] (همان قاعدهٔ اپ‌ها: noteParts) */
function wnParts(text) {
  for (const sep of [' — ', ': ', '؛ ']) {
    const i = text.indexOf(sep);
    if (i > 0 && i < 60) return [text.slice(0, i).trim(), text.slice(i + sep.length).trim()];
  }
  return [text, ''];
}
function wnKind(t) {
  const has = w => w.some(x => t.includes(x));
  if (has(['رفع', 'خطا', 'درست شد'])) return 'check';
  if (has(['پردازش', 'پردازنده', 'سرور'])) return 'cpu';
  if (has(['فوری', 'اعلان', 'لحظه', 'همگام'])) return 'zap';
  if (has(['طرح', 'ظاهر', 'تاریک', 'روشن', 'رنگ'])) return 'moon';
  if (has(['امنیت', 'رمز', 'ورود'])) return 'shield';
  return 'spark';
}
function wnIcon(kind, size) {
  const P = {
    spark: '<path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  };
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[kind] || P.spark}</svg>`;
}
function showReleaseHistory() {
  const list = WHATS_NEW.length ? WHATS_NEW : [];
  S.modalTitle = 'همهٔ تغییرات نسخه‌ها';
  modal(`<div class="wn">${list.length ? list.map(r => `<div class="wn-ver">نسخهٔ <bdi class="ltr">${esc(r.v)}</bdi></div>
    <ul class="wn-list">${r.n.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')
    : '<div class="small muted">یادداشتی ثبت نشده است.</div>'}
    <button class="btn primary block" data-act="modal-close" style="margin-top:12px">بستن</button></div>`);
}
async function maybeShowReleaseNotes() {
  try {
    const current = CLIENT_VERSION;
    let seen = null;
    try { seen = localStorage.getItem(WN_SEEN); } catch (e) { /* noop */ }
    let rel = whatsNewPending(current, seen);
    /* سرور مدرسه که خودش به‌روز شده و یادداشتی دارد که هنوز در فهرست نیست */
    const info = (S.boot && S.boot.update) || null;
    if (!rel.length && info && info.version && Array.isArray(info.notes) && info.notes.length && seen !== info.version
        && wnCmp(info.version, seen || '0.0.0') > 0) {
      rel = [{ v: info.version, n: info.notes.map(String) }];
    }
    try { localStorage.setItem(WN_SEEN, current); } catch (e) { /* noop */ }
    if (!rel.length) return;
    S.modalTitle = 'چه چیزهایی تازه است؟';
    modal(whatsNewHtml(rel, current), { cls: 'wn-modal' });
  } catch (e) { /* بی‌اهمیت */ }
}

async function start() {
  try {
    const boot = await api('/api/bootstrap');
    S.boot = boot; S.user = boot.user; S.role = boot.role;
    S.server = Object.assign({}, S.server, {
      ok: true, version: boot.version, school: boot.school, setupDone: true,
      publicUrl: boot.public_url || S.server.publicUrl || null,
    });
    S.clockOffset = new Date(boot.server_time).getTime() - Date.now();
    /* مالکِ وضعیت پایدار (قرینهٔ DeviceOwner بومی، ردیف ۷۴): پیش از هر
       pull/flush — وگرنه صف/مکان‌نمای مدرسهٔ قبلی به مدرسهٔ تازه می‌ریزد.
       ترتیب مهم است: payesh.lastuser باید بعد از ادعا نوشته شود، وگرنه
       نسبت‌دادن صفِ بی‌برچسب (ارتقا) به کاربر تازه غلط می‌شود. */
    const claim = await claimClientState(stateOwnerTag(boot.school, boot.user));
    if (claim === 'blocked') {
      S.offline = true;
      toast('روی این دستگاه ثبت‌های ارسال‌نشدهٔ کاربر دیگری هست — آن کاربر باید یک بار وارد شود تا ارسال شوند', 'err');
      S.user = null; S.role = null; S.session = ''; S.data = {};
      try { localStorage.removeItem('payesh.session'); } catch (e) { /* noop */ }
      renderLock();
      return;
    }
    try { localStorage.setItem('payesh.lastuser', JSON.stringify({ user: boot.user, role: boot.role, version: boot.version, school: boot.school })); } catch (e) { /* noop */ }
    try { localStorage.removeItem('payesh.state.blocked'); } catch (e) { /* noop */ }
    const cached = await cacheRead();
    if (cached) {
      S.data = {};
      for (const c of Object.keys(cached)) S.data[c] = new Map(cached[c].map(r => [Number(r.id), r]));
    }
    /* D‑23/F‑04: هیچ کلید/اعتبارنامه‌ای روی دستگاه نگه داشته نمی‌شود.
       نوشتن در صندوقچه فقط از سرور انجام می‌شود؛ نسخهٔ قدیمی که پیکربندی را
       در localStorage می‌ریخت، همین‌جا پاک‌سازی می‌شود. */
    try { localStorage.removeItem('payesh.cloudcfg'); } catch (e) { /* noop */ }
    try { await pullAll(); await flushQueue(); S.offline = false; }
    catch (e) { /* آفلاین: با کش ادامه می‌دهیم */ S.offline = true; }
    routeFromHash();
    render();
    scheduleSync();
    startLive();                 /* تطبیقی: ۱ ثانیه فعال، عقب‌نشینی بی‌کاری (ردیف ۴۲) */
    checkUpdate(true);
    maybeShowReleaseNotes();
    maybeFixPhoneAccess();
    if (S.role === 'manager') loadRemoteUpdate(false).then(() => { updateTopChrome(); if (S.remote && S.remote.available) render(); });
  } catch (e) {
    toast('اتصال به سرور برقرار نشد: ' + e.message, 'err');
    renderLock();
  }
}

let syncTimer = null, updateTimer = null, remoteTimer = null;
/* ردیف ۴۲: به‌جای تایمر ثابت ۹۰ ثانیه‌ای، زمان‌بند تطبیقی با jitter؛
   در پس‌زمینه یا آفلاین کاملاً متوقف است (تلف نشدن داده/باتری). */
let syncSweepDelay = 90_000;
function syncSweepTick() {
  const hidden = typeof document !== 'undefined' && document.hidden;
  const idleOk = S.online && S.session && !hidden;
  /* ردیف ۱۷۷: وقتی جریان رویداد وصل است و صفی نیست، دریافت کامل لازم نیست — خبر تغییر خودش می‌آید */
  const covered = liveEvents && liveEvents.ok && !(S.queue && S.queue.length);
  if (idleOk && !covered) syncNow(true);
  const S2 = globalThis.PayeshSchedule;
  scheduleSyncSweep(S2 ? S2.sweepDelay(idleOk, null) : (idleOk ? 90_000 : 5 * 60_000));
}
function scheduleSyncSweep(ms) {
  if (syncTimer) clearTimeout(syncTimer);
  syncSweepDelay = ms;
  syncTimer = setTimeout(syncSweepTick, ms);
}
function scheduleSync() {
  scheduleSyncSweep(globalThis.PayeshSchedule ? globalThis.PayeshSchedule.sweepDelay(true, null) : 90_000);
  /* بررسی دوره‌ای آپدیت — سبک و بی‌صدا */
  if (updateTimer) clearInterval(updateTimer);
  updateTimer = setInterval(() => { if (S.online) checkUpdate(true); }, 5 * 60_000);
  /* نسخهٔ منتشرشده در مخزن را هم دوره‌ای ببین (فقط مدیر) */
  if (remoteTimer) clearInterval(remoteTimer);
  remoteTimer = setInterval(() => {
    if (S.online && S.role === 'manager' && !S.remoteBusy) loadRemoteUpdate(false).then(() => updateTopChrome());
  }, 20 * 60_000);
}
window.addEventListener('online', () => {
  S.online = true;
  /* ردیف ۴۲ — ضد طوفان: هر دستگاه با تأخیر تصادفی برمی‌گردد */
  const back = globalThis.PayeshSchedule ? globalThis.PayeshSchedule.reconnectDelay(null) : Math.round(Math.random() * 2000);
  setTimeout(() => { syncNow(true); liveKick(); }, back);
  if (S.session) checkUpdate(true);
  render();
});
window.addEventListener('offline', () => { S.online = false; render(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.session) return;
  syncNow(true);
  checkUpdate(true);          /* هر بار که کاربر برمی‌گردد: نسخه چک می‌شود */
  if (S.role === 'manager' && !S.remoteBusy && !$('#upd-overlay')) {
    loadRemoteUpdate(false).then(() => updateTopChrome());
  }
});

/* ── مسیریابی ───────────────────────────────────────────────────── */
function hashParts() {
  const h = String(location.hash || '#/home').replace(/^#\/?/, '');
  const [r, ...rest] = h.split('/');
  return { route: r || 'home', params: rest };
}
function routeFromHash() {
  const { route, params } = hashParts();
  S.route = route; S.params = params;
}
function go(route) { location.hash = '#/' + route; }

/* ── کد پیوند از پیوند/QR ──────────────────────────────────────────
   سه شکل پشتیبانی می‌شود:  #/pair=CODE  ·  #/pair?c=CODE  ·  #/join/CODE */
function pairCodeFromHash() {
  const h = String(location.hash || '');
  const m = h.match(/#\/(?:join|pair)[=\/]?([A-Za-z0-9-]{4,})/) || h.match(/[?&]c=([A-Za-z0-9-]{4,})/);
  return m ? m[1].replace(/[^0-9A-Za-z]/g, '').toUpperCase() : '';
}
function linkPairCode() {
  const injected = String((typeof window !== 'undefined' && window.PAYESH_PAIR_CODE) || '').replace(/[^0-9A-Za-z]/g, '');
  return injected || pairCodeFromHash();
}
/* در برنامهٔ نصب‌شده، اسکن QR یا پیوند payesh://pair?c=… باید بی‌درنگ
   وارد حساب شود — بی‌هیچ رمز و بی‌هیچ دکمه‌ای. */
async function autoPairFromLink() {
  const code = linkPairCode();
  if (!code) return false;
  if (S.deviceToken || S.session) return false;              /* از قبل وارد است */
  const inApp = typeof window !== 'undefined' && window.PAYESH_BUNDLED === true;
  const asked = /#\/pair[=\/]/.test(String(location.hash || '')) && /auto=1/.test(String(location.hash || ''));
  if (!inApp && !asked) return false;                        /* در مرورگر، صفحهٔ راهنما نشان داده می‌شود */
  try {
    const r = await api('/api/auth/pair', { method: 'POST', body: { code, platform: platformName(), name: deviceName() } });
    /* کد پیوند دائمی است؛ دیگر «مصرف‌شده» علامت نمی‌خورد تا بعد از
       خروج از حساب هم همان کارت دوباره کار کند. */
    saveDevice(r.device_token);
    saveSession(r.session.token);
    S.user = r.user; S.role = r.user.role;
    try { if (window.PayeshNative && window.PayeshNative.pairCodeUsed) window.PayeshNative.pairCodeUsed(); } catch (e) { /* noop */ }
    if (String(location.hash || '').indexOf('/pair') >= 0) location.hash = '#/home';
    toast('خوش آمدید ' + (r.user.name || ''), 'ok');
    await start();
    return true;
  } catch (e) {
    const map = {
      bad_code: 'کد پیوند نامعتبر است', code_revoked: 'این کد باطل شده — مدیر کد تازه ساخته است؛ کارت تازه را بگیرید', code_used: 'این کد باطل شده — از مدیر کد تازه بگیرید',
      code_expired: 'کد منقضی شده — از مدیر کد تازه بگیرید', user_inactive: 'حساب غیرفعال است',
    };
    toast(map[e.message] || 'ورود خودکار نشد: ' + e.message, 'err');
    return false;
  }
}
window.addEventListener('hashchange', async () => {
  routeFromHash();
  if (/\/pair[=\/]/.test(String(location.hash || '')) && await autoPairFromLink()) return;
  /* پیش از ورود: صفحهٔ اسکن هم باید باز شود */
  if ((!S.session || !S.user) && S.route === 'scan' && typeof window.renderScanPage === 'function') {
    window.renderScanPage();
    window.scrollTo(0, 0);
    return;
  }
  render();
  maybeOpenInstalledApp();
  window.scrollTo(0, 0);
  if (S.route === 'network' && S.role === 'manager') { await loadNetwork(false); render(); }
});

/* ── آینهٔ داده و پشتیبان روزانه (فقط مدیر، روی سیستم مدرسه) ─────── */
async function loadMirror() {
  if (PHONE_MODE) { S.mirror = null; return null; }
  try {
    const r = await api('/api/admin/mirror', { noAuthRedirect: true });
    S.mirror = r;
    return r;
  } catch (e) {
    S.mirror = { error: friendlyError(e), mirror: null, daily: [] };
    return S.mirror;
  }
}

async function actMirrorRefresh() {
  if (PHONE_MODE) { toast('این کار روی رایانهٔ مدرسه انجام می‌شود', 'err'); return; }
  try {
    const r = await api('/api/admin/mirror/refresh', { method: 'POST', body: {} });
    S.mirror = r;
    render();
    toast('آینه به‌روز شد · ' + fa((r.mirror && r.mirror.total) || 0) + ' رکورد' +
      (r.mirror && r.mirror.ok ? ' — با دیتابیس یکی است ✅' : ' — اختلاف باقی است'), 'ok');
  } catch (e) { toast('به‌روزرسانی نشد: ' + friendlyError(e), 'err'); }
}

async function actMirrorRestore() {
  const input = document.getElementById('restore-file');
  const file = input && input.files && input.files[0];
  if (!file) { toast('اول فایل پشتیبان (.json) را انتخاب کنید', 'err'); return; }
  if (file.size > 60 * 1024 * 1024) { toast('این فایل بزرگ‌تر از حد مجاز است', 'err'); return; }
  const replace = confirm('اطلاعات همین فایل روی سیستم نوشته شود؟\n\nتأیید = بازگردانی و حفظ رکوردهای فعلی\nانصراف = لغو');
  let text = '';
  try { text = await file.text(); } catch (e) { toast('فایل خوانده نشد', 'err'); return; }
  let data = null;
  try { data = JSON.parse(text); } catch (e) { toast('این فایل پشتیبان معتبر نیست (JSON ناخوانا)', 'err'); return; }
  if (!data || data.format !== 'payesh-backup') { toast('این فایل، فایل پشتیبان پایش نیست', 'err'); return; }
  try {
    const r = await api('/api/admin/restore', { method: 'POST', body: { data, replace: false } });
    const n = r.report && r.report.restored ? Object.keys(r.report.restored).reduce((a, k) => a + Number(r.report.restored[k] || 0), 0) : 0;
    toast('بازیابی انجام شد · ' + fa(n) + ' رکورد' + (r.safety ? ' · نسخهٔ ایمنی: ' + r.safety : ''), 'ok');
    S.mirror = undefined;
    await pullAll().catch(() => {});
    await loadMirror().catch(() => {});
    render();
  } catch (e) { toast('بازیابی نشد: ' + friendlyError(e), 'err'); }
}

/* ── وضعیت شبکه/تونل (فقط مدیر) ─────────────────────────────────── */
async function loadNetwork(force) {
  if (PHONE_MODE) { S.network = { phone: true, lan_urls: [], public: {} }; return S.network; }
  try {
    const r = await api('/api/admin/network' + (force ? '?force=1' : ''), { noAuthRedirect: true });
    S.network = r;
    if (r.public_url) S.server.publicUrl = r.public_url;
    return r;
  } catch (e) {
    S.network = S.network || {};
    return null;
  }
}

/* ── رندر ───────────────────────────────────────────────────────── */

/* ── حفظ فوکوس و صفحه‌کلید هنگام بازسازی صفحه ─────────────────────────
   روی گوشی، اگر کادرِ در حال تایپ از DOM برداشته شود، صفحه‌کلید بسته می‌شود
   و کاربر باید برای هر رقم دوباره روی کادر بزند. پس هر بار که صفحه بازسازی
   می‌شود: کادرِ فعال و جای نشانگر را نگه می‌داریم و بعد برمی‌گردانیم. */
function focusSnapshot() {
  const el = document.activeElement;
  if (!el || !el.tagName) return null;
  const tag = el.tagName.toLowerCase();
  if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return null;
  const key = el.getAttribute('data-focus-key') || el.getAttribute('name') || el.id || '';
  if (!key) return null;
  const form = el.form && el.form.getAttribute ? (el.form.getAttribute('data-form') || '') : '';
  let start = null, end = null;
  try { start = el.selectionStart; end = el.selectionEnd; } catch (e) { /* بعضی کادرها ندارند */ }
  return { key, form, start, end, value: el.value };
}

function focusRestore(snap) {
  if (!snap) return;
  let el = null;
  const scope = snap.form ? document.querySelector('form[data-form="' + snap.form + '"]') : document;
  if (scope && scope.elements) {
    el = scope.elements[snap.key] || null;
  }
  if (!el && document.getElementById) el = document.getElementById(snap.key);
  if (!el && document.querySelectorAll) {
    /* کادرهایی که «name» ندارند (مثل کادر جستجو که فقط id/data-focus-key
       دارد) هم پیدا می‌شوند؛ وگرنه بعد از هر بازسازی، فوکوس و صفحه‌کلید
       می‌پرید و کاربر باید دوباره روی کادر می‌زد. */
    const all = document.querySelectorAll('input, textarea, select');
    for (const cand of all) {
      const k = cand.getAttribute('name') || cand.getAttribute('data-focus-key') || cand.id || '';
      if (k === snap.key) { el = cand; break; }
    }
  }
  if (!el || typeof el.focus !== 'function') return;
  try {
    if (el.value !== snap.value) el.value = snap.value;
    el.focus({ preventScroll: true });
    if (snap.start != null && el.setSelectionRange) el.setSelectionRange(snap.start, snap.end);
  } catch (e) { /* بی‌صدا */ }
}

/* جایگزینی محتوای صفحه با نگه‌داشتن فوکوس/صفحه‌کلید */
function paintApp(html) {
  const root = $('#app');
  if (!root) return;
  const snap = focusSnapshot();
  root.innerHTML = html;
  if (snap) focusRestore(snap);
}

/* رمزهای کاربران فقط وقتی لازم‌اند که مدیر پنجرهٔ «کاربری» کسی را باز
   کند؛ پس تنبل خوانده می‌شوند — نه با هر ورود به صفحهٔ کاربران، که هم
   صفحه را بی‌دلیل دوباره می‌ساخت و هم مدیر را منتظر پاسخ سرور می‌گذاشت. */
let _credsPromise = null;
async function loadCreds() {
  if (S.creds !== undefined) return S.creds;
  if (_credsPromise) return _credsPromise;
  _credsPromise = (async () => {
    try {
      const r = await api('/api/admin/users/credentials');
      const m = {};
      (r.users || []).forEach(u => { m[u.id] = u; });
      S.creds = m;
    } catch (e) { S.creds = {}; }
    _credsPromise = null;
    return S.creds;
  })();
  return _credsPromise;
}

function render() {
  const root = $('#app');
  if (!root) return;
  if (!S.session || !S.user) return;
  /* ردیف ۱۹۷ (F16): تا رمز اولیه عوض نشده، فقط فرم رمز تازه */
  if (S.mustChange && !PHONE_MODE && typeof forcedPasswordHtml === 'function') {
    paintApp(shellHtml(forcedPasswordHtml()));
    updateTopChrome();
    return;
  }
  /* گارد مسیر: نقش‌ها فقط صفحه‌های مجاز خودشان را می‌بینند (مثل p2) */
  if (typeof window.authzCanRoute === 'function' && !window.authzCanRoute(S.route, S.role || (S.user && S.user.role))) {
    paintApp(shellHtml(window.authzDeniedHtml(S.route)));
    updateTopChrome();
    return;
  }
  const page = (window.PAGES && window.PAGES[S.route]) || null;
  const view = page ? page(S.params) : `<div class="card"><h3>صفحه پیدا نشد</h3><p class="muted">مسیر «${esc(S.route)}» وجود ندارد.</p></div>`;
  paintApp(shellHtml(view));
  /* بارگذاری تنبل وضعیت شبکه در صفحهٔ «شبکه» */
  if (S.route === 'network' && S.role === 'manager' && !S.network && !S._netLoading) {
    S._netLoading = true;
    loadNetwork(false).then(() => { S._netLoading = false; if (S.route === 'network') render(); });
  }

  /* وضعیت به‌روزرسانی در صفحهٔ «سیستم» (همان snapshot k3-reval) */
  if (S.route === 'system' && S.role === 'manager' && S.mirror === undefined && !S._mirrorLoading && !PHONE_MODE) {
    S._mirrorLoading = true;
    loadMirror().then(() => { S._mirrorLoading = false; if (S.route === 'system') render(); })
      .catch(() => { S._mirrorLoading = false; });
  }
  if (S.route === 'system' && S.role === 'manager' && S.upd === undefined && !S._updLoading) {
    S._updLoading = true;
    loadUpdState().then(() => { S._updLoading = false; if (S.route === 'system') render(); })
      .catch(() => { S._updLoading = false; });
  }

  if (S.route === 'cloud' && S.role === 'manager' && S.cloud === undefined && !S._cloudLoading) {
    S._cloudLoading = true;
    loadCloud().then(() => { S._cloudLoading = false; if (S.route === 'cloud') render(); });
  }
  updateTopChrome();
}


/* ── حافظهٔ ابری ────────────────────────────────────────────────── */
async function loadCloud() {
  if (PHONE_MODE) { S.cloud = { phone: true }; return S.cloud; }
  try { const r = await api('/api/admin/cloud'); S.cloud = r.config; }
  catch (e) { S.cloud = { configured: false }; toast('خواندن تنظیمات حافظهٔ ابری ناموفق: ' + e.message, 'err'); }
}
function cloudForm() {
  /* فقط فیلدهای پرشده فرستاده می‌شوند تا مقادیر فعلی/پیش‌فرض پاک نشوند */
  const v = id => (($('#' + id) || {}).value || '').trim();
  const map = [['endpoint', 'cl-endpoint'], ['bucket', 'cl-bucket'], ['region', 'cl-region'], ['accessKey', 'cl-access'], ['secret', 'cl-secret']];
  const out = {};
  for (const [k, id] of map) { const val = v(id); if (val) out[k] = val; }
  return out;
}
function cloudStepsHtml(r) {
  const rows = (r.steps || []).map(s => `<div class="row" style="gap:8px;align-items:center;margin-top:4px">
    <span>${s.ok ? '✅' : '⛔'}</span><span>${esc(s.name)}</span>
    ${s.ms ? `<span class="muted">${fa(s.ms)}ms</span>` : ''}
    ${s.note ? `<span class="muted">— ${esc(s.note)}</span>` : ''}</div>`).join('');
  const head = r.ok
    ? `<b style="color:#15803d">حافظهٔ ابری سالم است</b> <span class="muted">(${fa(r.ms)}ms)</span>`
    : `<b style="color:#b91c1c">وصل نشد</b> <span class="muted">${esc(r.error || '')}</span>`;
  return head + rows;
}

/* ── آپدیت ──────────────────────────────────────────────────────── */
/* نسخهٔ نصب‌شده روی همین دستگاه را از سرویس‌ورکر می‌پرسیم
   (نه از سرور — وگرنه بعد از آپدیت سرور، کلاینت کهنه هرگز آپدیت نمی‌بیند) */
function swAsk(msg, timeout = 1200) {
  return new Promise(resolve => {
    const sw = navigator.serviceWorker;
    if (!sw || !sw.controller) return resolve(null);
    try {
      const ch = new MessageChannel();
      ch.port1.onmessage = e => resolve(e.data || null);
      sw.controller.postMessage(msg, [ch.port2]);
      setTimeout(() => resolve(null), timeout);
    } catch (e) { resolve(null); }
  });
}

async function checkUpdate(silent = false) {
  if (!navigator.serviceWorker) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
    const v = await swAsk({ type: 'GET_VERSION' });
    const current = (v && v.version) || S.server.version || '0.0.0';
    const r = await api('/api/update/check?current=' + encodeURIComponent(current), { noAuthRedirect: true });
    S.update = r.up_to_date ? null : r;
    if (!silent && !r.up_to_date) toast('نسخهٔ جدید آماده است — از «سیستم» به‌روزرسانی کنید', 'ok');
    const bar = $('#update-bar');
    if (bar) bar.outerHTML = updateBarHtml();
    return r;
  } catch (e) { return null; }
}

async function applyUpdate() {
  if (!navigator.serviceWorker) { location.reload(); return; }
  toast('در حال دریافت تغییرات…');
  S.wantReload = true;
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg && reg.active) reg.active.postMessage({ type: 'CHECK_UPDATE', reload: true });
  /* اگر سرویس‌ورکر پاسخ نداد، حداکثر پس از ۱۲ ثانیه بازخوانی کن */
  setTimeout(() => { if (S.wantReload) location.reload(); }, 12000);
}

/* ── به‌روزرسانی درجا (فقط مدیر) ───────────────────────────────────
   خود سرور مدرسه نسخهٔ منتشرشده را می‌بیند و فقط فایل‌های تغییرکرده را
   می‌گیرد؛ کلاینت هم کش خودش را با دلتا تازه می‌کند. */
async function loadRemoteUpdate(force = false) {
  if (S.role !== 'manager') { S.remote = null; return null; }
  try {
    S.remoteBusy = true;
    const r = force
      ? (await api('/api/admin/update/check', { method: 'POST', body: { force: true } })).plan
      : null;
    const info = force ? null : await api('/api/admin/update');
    const plan = r || (info && info.plan) || null;
    S.remote = Object.assign({}, plan || { ok: false, error: 'unavailable' }, {
      last: (info && info.last) || (S.remote && S.remote.last) || null,
      auto: info ? info.auto : (S.remote && S.remote.auto),
      auto_apply: info ? info.auto_apply : (S.remote && S.remote.auto_apply),
      base: info ? info.base : (S.remote && S.remote.base),
      bases: (info && info.bases) || (S.remote && S.remote.bases) || [],
    });
    if (S.remote && S.remote.available && !force) {
      toast('نسخهٔ ' + fa(S.remote.remote_version) + ' منتشر شده — فقط فایل‌های تغییرکرده', 'ok');
    }
    updateTopChrome();
    return S.remote;
  } catch (e) {
    S.remote = Object.assign({}, S.remote || {}, { ok: false, error: e.message });
    return S.remote;
  } finally { S.remoteBusy = false; }
}

/* ══════════════ به‌روزرسانی — همان چرخهٔ k3-reval ══════════════════
   بررسی → (نسخهٔ تازه) → دانلودِ فقط فایل‌های تغییرکرده با درصد پیشرفت
   → «آمادهٔ نصب» → نصب. دقیقاً همان state machine نسخهٔ k3-reval
   (src/updater.js) ولی روی موتور دلتای همین برنامه.
   ═══════════════════════════════════════════════════════════════════ */
async function loadUpdState() {
  if (S.role !== 'manager') { S.upd = null; return null; }
  try {
    const r = await api('/api/admin/update/state', { noAuthRedirect: true });
    S.upd = r.state || null;
  } catch (e) { /* بی‌صدا — آفلاین */ }
  return S.upd;
}

let updPollTimer = null;
function updPoll(on) {
  if (updPollTimer) { clearInterval(updPollTimer); updPollTimer = null; }
  if (!on) return;
  updPollTimer = setInterval(async () => {
    const st = await loadUpdState();
    if (!st) return;
    const busy = st.status === 'downloading' || st.status === 'installing' || st.status === 'checking';
    updOverlayShow(st);
    if (!busy) {
      updPoll(false);
      if (st.status === 'ready') { hideUpdateOverlay(); render(); }
    }
  }, 800);
}

function updPctBar(st) {
  const pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
  return `<div style="height:10px;background:#e5e7eb;border-radius:999px;overflow:hidden;margin:12px 0 6px">
      <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#6366f1,#8b5cf6);transition:width .3s"></div>
    </div>
    <div class="small muted">${fa(pct)}٪${st.totalKb ? ' · ' + fa(st.receivedKb || 0) + ' از ' + fa(st.totalKb) + ' کیلوبایت' : ''}</div>`;
}

function updOverlayShow(st) {
  const el = document.getElementById('upd-overlay') || updateOverlay('', '');
  let title = 'در حال به‌روزرسانی';
  let sub = '';
  if (st.status === 'checking') { title = 'بررسی نسخهٔ تازه'; sub = 'چند لحظه…'; }
  else if (st.status === 'downloading') { title = 'در حال دانلود تغییرات'; sub = 'فقط فایل‌هایی که عوض شده‌اند'; }
  else if (st.status === 'installing') { title = 'در حال نصب'; sub = 'فایل‌های تازه جای‌گذاری می‌شوند'; }
  else if (st.status === 'ready') { title = 'آمادهٔ نصب'; sub = 'دانلود کامل شد'; }
  else if (st.status === 'error') { title = 'به‌روزرسانی انجام نشد'; sub = st.errorText || st.error || ''; }
  el.innerHTML = `<div class="card" style="max-width:420px;text-align:center;direction:rtl">
      <div style="font-size:34px;margin-bottom:6px">${st.status === 'error' ? '⚠️' : '🔄'}</div>
      <div style="font-weight:700;font-size:1.05rem">${esc(title)}</div>
      <div class="small muted" style="margin-top:8px">${esc(sub || '')}</div>
      ${st.status === 'downloading' ? updPctBar(st) : ''}
      ${st.mode === 'patch' && st.savedMb ? `<div class="small muted" style="margin-top:8px">این روش ${fa(st.savedMb)} مگابایت کم‌تر از نصب‌کنندهٔ کامل دانلود می‌کند</div>` : ''}
    </div>`;
  return el;
}

/* یک کلیک: بررسی → دانلود → نصب */
async function updOneClick() {
  if (S.role !== 'manager') { toast('فقط مدیر سیستم می‌تواند به‌روزرسانی کند', 'err'); return; }
  if (S.remoteBusy) return;
  S.remoteBusy = true;
  const prev = (S.server && S.server.version) || '0.0.0';
  try {
    await loadRemoteUpdate(true);
    const st0 = await loadUpdState();
    if (!st0 || !st0.hasUpdate) { toast('برنامه به‌روز است', 'ok'); S.remoteBusy = false; updPoll(false); hideUpdateOverlay(); render(); return; }

    /* ۱) دانلود با نمایش درصد */
    updOverlayShow({ status: 'downloading', percent: 0, mode: st0.mode, savedMb: st0.savedMb });
    updPoll(true);
    const dl = await api('/api/admin/update/download', { method: 'POST', body: {} });
    if (!dl.ok) {
      throw new Error(dl.detail || dl.error || 'download_failed');
    }
    if (!dl.available) {
      updPoll(false); hideUpdateOverlay(); S.remoteBusy = false;
      toast('برنامه همین حالا به‌روز است', 'ok');
      await loadRemoteUpdate(true); render(); return;
    }
    await loadUpdState();
    updOverlayShow(S.upd || { status: 'ready' });

    /* ۲) نصب */
    const r = await api('/api/admin/update/install', { method: 'POST', body: {} });
    if (!r.ok) throw new Error(r.detail || r.error || 'apply_failed');
    if (!r.applied) {
      updPoll(false); hideUpdateOverlay(); S.remoteBusy = false;
      toast('برنامه همین حالا به‌روز است', 'ok');
      await loadRemoteUpdate(true); render(); return;
    }
    try { localStorage.removeItem('payesh.upd.dismiss'); } catch (e) { /* بی‌صدا */ }
    const kb = Math.max(1, Math.round((r.bytes || 0) / 1024));
    toast('نسخهٔ ' + fa(r.version) + ' نصب شد — ' + fa(r.files) + ' فایل، ' + fa(kb) + ' کیلوبایت', 'ok');
    if (r.restart) {
      updateOverlay('نسخهٔ ' + fa(r.version) + ' نصب شد', 'برنامهٔ مدرسه دوباره راه می‌افتد؛ چند لحظه…');
      await waitForRestart(prev, r.version);
      return;
    }
    updPoll(false); hideUpdateOverlay();
    await refreshClientCache();
  } catch (e) {
    updPoll(false);
    let msg = String(e.message || '');
    try { await loadUpdState(); } catch (e2) { /* بی‌صدا */ }
    if (S.upd && S.upd.errorText) msg = S.upd.errorText;
    else if (/needs_admin/.test(msg)) msg = 'این آپدیت کد سرور را عوض می‌کند و پوشهٔ نصب محافظت‌شده است — یک‌بار نصب‌کنندهٔ تازه را اجرا کنید؛ از آن پس آپدیت‌ها خودکار می‌شوند.';
    else if (/EACCES|EPERM|apply_failed/.test(msg)) msg = 'اجازهٔ نوشتن در پوشهٔ نصب نبود — یک‌بار نصب‌کنندهٔ تازه را اجرا کنید.';
    else if (/download_failed|timeout/i.test(msg)) msg = 'دانلود کامل نشد — اتصال اینترنت را بررسی کنید و دوباره بزنید؛ برنامه دست‌نخورده مانده است.';
    hideUpdateOverlay();
    toast('به‌روزرسانی ناموفق: ' + msg, 'err');
    render();
  } finally {
    S.remoteBusy = false;
  }
}

/* «دانلود» و «نصب» جدا (حالت k3-reval: آمادهٔ نصب) */
async function updDownload() {
  if (S.remoteBusy) return;
  S.remoteBusy = true;
  updPoll(true);
  updOverlayShow({ status: 'downloading', percent: 0 });
  try {
    const r = await api('/api/admin/update/download', { method: 'POST', body: {} });
    await loadUpdState();
    if (!r.ok) toast('دانلود انجام نشد: ' + (r.error === 'download_failed' ? 'اتصال را بررسی کنید' : (r.error || '')), 'err');
    else if (!r.available) toast('برنامه به‌روز است', 'ok');
    else toast('دانلود کامل شد — حالا «نصب» را بزنید', 'ok');
  } catch (e) { toast('دانلود انجام نشد: ' + e.message, 'err'); }
  finally { S.remoteBusy = false; updPoll(false); hideUpdateOverlay(); render(); }
}

async function updInstall() {
  if (S.remoteBusy) return;
  S.remoteBusy = true;
  const prev = (S.server && S.server.version) || '0.0.0';
  try {
    const r = await api('/api/admin/update/install', { method: 'POST', body: {} });
    if (!r.ok) throw new Error(r.detail || r.error || 'apply_failed');
    try { localStorage.removeItem('payesh.upd.dismiss'); } catch (e) { /* بی‌صدا */ }
    toast('نسخهٔ ' + fa(r.version) + ' نصب شد', 'ok');
    if (r.restart) {
      updateOverlay('نسخهٔ ' + fa(r.version) + ' نصب شد', 'برنامه دوباره راه می‌افتد؛ چند لحظه…');
      await waitForRestart(prev, r.version);
      return;
    }
    await refreshClientCache();
  } catch (e) {
    toast('نصب انجام نشد: ' + e.message, 'err');
    render();
  } finally { S.remoteBusy = false; }
}

function updateOverlay(text, sub) {
  let el = $('#upd-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'upd-overlay';
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(3px)';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="card" style="max-width:420px;text-align:center">' +
    '<div style="font-size:34px;margin-bottom:6px">🔄</div>' +
    '<div style="font-weight:700;font-size:1.05rem">' + esc(text) + '</div>' +
    '<div class="small muted" style="margin-top:8px">' + esc(sub || '') + '</div>' +
    '<div style="width:22px;height:22px;border:3px solid rgba(99,102,241,.22);border-top-color:#6366f1;border-radius:50%;animation:spin .8s linear infinite;margin:14px auto 0"></div></div>';
  return el;
}
function hideUpdateOverlay() { const el = $('#upd-overlay'); if (el) el.remove(); }

async function waitForRestart(previousVersion, version) {
  const started = Date.now();
  /* تا سه دقیقه صبر می‌کنیم؛ راه‌انداز خودکار (ناظر) سرور را برمی‌گرداند.
     هیچ‌وقت به کاربر نمی‌گوییم «برنامه را ببندید». */
  while (Date.now() - started < 180_000) {
    await new Promise(r => setTimeout(r, 1500));
    try {
      const h = await fetchTimeout(apiUrl('/api/health'), { cache: 'no-store' }, 5_000).then(r => r.json());
      const sameProcess = h.version === previousVersion;
      if (!sameProcess || (h.installed_version && h.installed_version === version && !h.restart_pending)) {
        updateOverlay('نسخهٔ ' + fa(h.version) + ' فعال شد', 'در حال بازخوانی برنامه…');
        await new Promise(r => setTimeout(r, 600));
        location.reload();
        return;
      }
    } catch (e) {
      /* سرور در حال بالا آمدن است — ادامه می‌دهیم */
      const secs = Math.round((Date.now() - started) / 1000);
      updateOverlay('نسخهٔ ' + fa(version) + ' نصب شد', 'برنامهٔ مدرسه دوباره راه می‌افتد… (' + fa(secs) + ' ثانیه)');
    }
  }
  /* خودکار برنگشت: خودمان یک‌بار تلاش می‌کنیم، بعد دکمهٔ تلاش دوباره */
  try { await fetch(apiUrl('/api/admin/update/restart'), { method: 'POST', headers: { authorization: 'Bearer ' + S.session } }); } catch (e) { /* noop */ }
  updateOverlay('در حال آماده کردن نسخهٔ تازه', 'اگر بیشتر طول کشید، «تلاش دوباره» را بزنید — نیازی به بستن برنامه نیست.');
  const ov = $('#upd-overlay');
  if (ov && !ov.querySelector('[data-act="upd-retry"]')) {
    const card = ov.querySelector('.card') || ov;
    const b = document.createElement('button');
    b.className = 'btn primary block';
    b.setAttribute('data-act', 'upd-retry');
    b.style.marginTop = '12px';
    b.textContent = 'تلاش دوباره';
    card.appendChild(b);
  }
}

async function applyRemoteUpdate() {
  if (S.role !== 'manager') { toast('فقط مدیر سیستم می‌تواند به‌روزرسانی کند', 'err'); return; }
  if (S.remoteBusy) return;
  const prev = (S.server && S.server.version) || '0.0.0';
  S.remoteBusy = true;
  toast('در حال گرفتن فقط فایل‌های تغییرکرده…');
  updateOverlay('در حال دریافت تغییرات', 'فقط بخش‌هایی که عوض شده‌اند دانلود می‌شوند');
  try {
    const r = await api('/api/admin/update/apply', { method: 'POST', body: {} });
    if (!r.ok) throw new Error(r.detail || r.error || 'خطا');
    if (!r.applied) {
      hideUpdateOverlay(); S.remoteBusy = false;
      toast('برنامه همین حالا به‌روز است', 'ok');
      await loadRemoteUpdate(true); render(); return;
    }
    const kb = Math.max(1, Math.round((r.bytes || 0) / 1024));
    try { localStorage.removeItem('payesh.upd.dismiss'); } catch (e) { /* noop */ }
    toast('نسخهٔ ' + fa(r.version) + ' نصب شد — ' + fa(r.files) + ' فایل، ' + fa(kb) + ' کیلوبایت', 'ok');
    if (r.restart) {
      updateOverlay('نسخهٔ ' + fa(r.version) + ' نصب شد', 'برنامهٔ مدرسه دوباره راه می‌افتد؛ چند لحظه…');
      await waitForRestart(prev, r.version);
      return;
    }
    S.remoteBusy = false;
    hideUpdateOverlay();
    await refreshClientCache();
  } catch (e) {
    S.remoteBusy = false; hideUpdateOverlay();
    const msg = String(e.message || '');
    const fa2 = /needs_admin/.test(msg)
      ? 'این آپدیت کدِ سرور را عوض می‌کند و پوشهٔ نصب محافظت‌شده است — یک‌بار نصب‌کنندهٔ تازه را اجرا کنید؛ از آن پس آپدیت‌ها خودکار می‌شوند.'
      : /EACCES|EPERM|apply_failed/.test(msg)
        ? 'اجازهٔ نوشتن در پوشهٔ نصب نبود. نصب‌کنندهٔ تازه این اجازه را می‌دهد (یک‌بار).'
        : msg;
    toast('به‌روزرسانی ناموفق: ' + fa2, 'err');
    await loadRemoteUpdate(true); render();
  }
}

async function refreshClientCache() {
  const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration().catch(() => null);
  if (!reg || !reg.active) { location.reload(); return; }
  S.wantReload = true;
  reg.active.postMessage({ type: 'CHECK_UPDATE', reload: true });
  setTimeout(() => { if (S.wantReload) location.reload(); }, 6000);
}

async function rollbackUpdate() {
  if (!confirm('به نسخهٔ قبلی برگردیم؟ فایل‌های فعلی جای‌گذاری می‌شوند (داده‌ها دست نمی‌خورند).')) return;
  const prev = (S.server && S.server.version) || '0.0.0';
  updateOverlay('در حال بازگشت به نسخهٔ قبل', 'کمی صبر کنید…');
  try {
    const r = await api('/api/admin/update/rollback', { method: 'POST' });
    if (!r.ok) throw new Error(r.error || 'خطا');
    await waitForRestart(prev, r.version);
  } catch (e) { hideUpdateOverlay(); toast('بازگشت ناموفق: ' + e.message, 'err'); }
}

/* ── ثبت Service Worker ─────────────────────────────────────────── */
if ('serviceWorker' in navigator && navigator.serviceWorker) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', ev => {
      const d = ev.data || {};
      if (d.type === 'VERSION' && d.version) S.installedVersion = d.version;
      if (d.type === 'UPDATE_DONE' && !d.up_to_date) {
        toast('آپدیت دریافت شد (' + (d.changed || 0) + ' فایل) — بازخوانی…', 'ok');
      }
      if (d.type === 'UPDATE_READY') {
        if (S.wantReload || d.reload) { S.wantReload = false; location.reload(); }
      }
      if (d.type === 'UPDATE_FAILED') toast('دریافت آپدیت ناموفق بود', 'err');
    });
  });
}

/* ── راه‌اندازی اولیهٔ برنامه ───────────────────────────────────── */
/* ── بالا آوردن برنامه بدون سرور (آفلاین) ──────────────────────────────
   روی گوشی/تبلت، همهٔ فایل‌ها داخل خود برنامه است؛ پس اگر سیستم مدرسه خاموش
   باشد هم کاربر آخرین وضعیت را می‌بیند و کارهایش در صف می‌ماند. */
async function startOffline() {
  try {
    const cached = await cacheRead();
    if (!cached) return false;
    const raw = localStorage.getItem('payesh.lastuser');
    if (!raw) return false;
    const last = JSON.parse(raw);
    S.data = {};
    for (const c of Object.keys(cached)) S.data[c] = new Map((cached[c] || []).map(r => [Number(r.id), r]));
    S.boot = S.boot || {};
    S.user = last.user; S.role = last.role;
    S.offline = true;
    S.server = Object.assign({}, S.server, {
      ok: false, offline: true, version: last.version || S.server.version, school: last.school || S.server.school,
      setupDone: true, baseUrl: API_BASE || null,
    });
    routeFromHash();
    render();
    scheduleSync();
    toast('سرور در دسترس نیست — آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود');
    return true;
  } catch (e) { return false; }
}


/* ── تعمیر خودکار دسترسی گوشی‌ها ────────────────────────────────────
   مدیر فقط برنامه را باز می‌کند؛ اگر دسترسی مرورگر به حافظهٔ مشترک بسته
   باشد، همین‌جا یک‌بار (و بعد هر ۱۲ ساعت) خودش درست می‌شود. */
async function maybeFixPhoneAccess() {
  try {
    if (PHONE_MODE || S.role !== 'manager' || !S.server || !S.server.ok) return;
    if (!S.server.cloudReady) return;
    const at = Number(localStorage.getItem('payesh.phonecheck.at') || 0);
    if (Date.now() - at < 12 * 3600 * 1000) return;
    localStorage.setItem('payesh.phonecheck.at', String(Date.now()));
    const r = await api('/api/admin/cloud/phone-check', { method: 'POST', body: {} });
    if (r && r.ok) {
      toast('دسترسی گوشی‌ها به حافظهٔ مشترک آماده است ✅', 'ok');
    } else if (r && r.steps) {
      S.phoneCheck = r;
      localStorage.removeItem('payesh.phonecheck.at');
      toast('دسترسی گوشی‌ها کامل نشد — در «حافظهٔ ابری» ببینید', 'err');
    }
  } catch (e) { /* بی‌صدا */ }
}

async function boot() {
  try {
    const [health, setup] = await Promise.all([
      fetchTimeout(apiUrl('/api/health'), { cache: 'no-store' }, 8_000).then(r => r.json()).catch(() => null),
      fetchTimeout(apiUrl('/api/setup/state'), { cache: 'no-store' }, 8_000).then(r => r.json()).catch(() => null),
    ]);
    if (!health || !health.ok) {
      /* سرور در دسترس نیست: روی گوشی/رایانهٔ بدون سرور، «کل برنامه» باید
         باز شود؛ پس اول همین دستگاه، بعد ورود با شماره+رمز از صندوقچه. */
      PHONE_MODE = true;
      S.server.version = CLIENT_VERSION;
      if (await startOffline()) return;
      if (String(location.hash || '').indexOf('#/scan') === 0 && typeof window.renderScanPage === 'function') {
        window.renderScanPage();
        return;
      }
      renderPhoneLogin(); return;
    }
    S.server = {
      ok: true, version: health.version, school: health.school,
      setupDone: !!(setup && !setup.needs_setup),
      publicUrl: health.public_url || null, instance: health.instance || null,
      dataDir: (setup && setup.data_dir) || health.data_dir || null,
      dbFile: (setup && setup.db_file) || health.db_file || null,
      hasPassword: !!(setup && setup.has_password),
      cloudReady: !!(health && health.cloud_ready),
    };
    if (health.server_time) S.clockOffset = new Date(health.server_time).getTime() - Date.now();
    /* اگر مرورگر نسخهٔ کهنه را از حافظه سرو می‌کند، یک‌بار خودمان را تازه می‌کنیم */
    if (health.version && CLIENT_VERSION !== '0.0.0' && health.version !== CLIENT_VERSION
        && !sessionStorage.getItem('payesh.client-refresh')) {
      sessionStorage.setItem('payesh.client-refresh', '1');
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const r of regs) await r.unregister();
        }
        if (window.caches) { const keys = await caches.keys(); for (const k of keys) await caches.delete(k); }
      } catch (e) { /* noop */ }
      location.reload();
      return;
    }
    if (!S.server.setupDone) { renderSetup(); return; }
    const tr = String(location.hash || '').match(/^#\/transfer\/([A-Za-z0-9_-]+)/);
    if (tr) { renderTransfer(tr[1]); return; }
    if (!S.deviceToken && await autoPairFromLink()) return;
    if (S.deviceToken) {
      /* دستگاهِ گره‌خورده: اول بی‌صدا نشست می‌گیریم؛ فقط اگر دستگاه باطل شده باشد، قفل */
      if (!S.session || !(await silentRefresh())) { renderLock(); return; }
      await start();
      return;
    }
    /* صفحهٔ اسکن، پیش از ورود هم باید باز شود (کاربر QR کارت را می‌آورد) */
    if (String(location.hash || '').indexOf('#/scan') === 0 && typeof window.renderScanPage === 'function') {
      window.renderScanPage();
      return;
    }
    renderPair();
    maybeOpenInstalledApp();
  } catch (e) {
    renderOffline();
  }
}
document.addEventListener('DOMContentLoaded', boot);
/* وقتی کاربر به برنامه برمی‌گردد، همان لحظه تازه‌سازی (نه تا یک ثانیه بعد) */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopLive(); closeLiveEvents(); return; }   /* ردیف ۱۷۷: پنهان ⇒ صفر درخواست */
    if (!S.session) return;
    openLiveEvents();
    liveKick();
  });
}

/* ═══════════════════════════════════════════════════════════════════
   کنش‌ها و فرم‌ها — واگذاری رویداد (بدون هیچ inline handler)
   ═══════════════════════════════════════════════════════════════════ */

/* debounce مشترک (client/formkit.js — FormKit)؛ اگر فایل بارگذاری نشود، بازگشتی درون‌خطی
   همان رفتار قبلی (۲۵۰ms) را می‌دهد تا جستجو بدون وقفه کار کند. */
const formDebounce = (typeof FormKit !== 'undefined' && FormKit.debounce)
  ? FormKit.debounce
  : function (fn, wait) {
      const w = Math.max(0, Number.isFinite(wait) ? wait : 250);
      let timer = null;
      return function (...args) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; fn(...args); }, w);
      };
    };

/* جستجوها: هر کادری که data-search دارد، بعد از ۲۵۰ میلی‌ثانیه سکوت (یک شمارندهٔ مشترک) */
const debouncedListSearch = formDebounce(() => render(), 250);
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-search]');
  if (!el) return;
  S[el.getAttribute('data-search')] = el.value;
  debouncedListSearch();
});

/* «داشبورد کوییک»: فیلتر زندهٔ ردیف‌ها (workout-row / history tr / session) بدون رندر دوباره */
document.addEventListener('input', (e) => {
  const el = e.target && e.target.closest ? e.target.closest('[data-board-filter]') : null;
  if (!el) return;
  const q = String(el.value || '').trim();
  const scope = el.closest('.ql-scene');
  if (!scope) return;
  scope.querySelectorAll('.board-filterable').forEach(row => {
    row.classList.toggle('board-hidden', !!q && String(row.textContent || '').indexOf(q) < 0);
  });
});

/* Row 180 — جستجوی سریع نوار کناری (طرح ۲): همان S.q صفحهٔ کاربران/دانش‌آموزان؛
   اگر جای دیگری هستیم، پس از ۲۵۰ میلی‌ثانیه به همان صفحه می‌رویم. Ctrl K = فوکوس. */
const debouncedSideSearch = formDebounce((route) => {
  if (route && S.route !== route) location.hash = '#/' + route;
  else render();
}, 250);
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-side-search]');
  if (!el) return;
  S.q = el.value;
  debouncedSideSearch(el.getAttribute('data-side-search'));
});
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || String(e.key || '').toLowerCase() !== 'k') return;
  const box = document.getElementById('side-q');
  if (!box || !box.offsetParent) return;
  e.preventDefault();
  box.focus();
  box.select();
});

/* ردیف ۱۹۷ (Q13 / F14): «تنظیمات پیشرفته» بعد از هر render باز/بسته می‌ماند (toggle حباب نمی‌زند ⇒ capture) */
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d || !d.matches || !d.matches('details[data-adv]')) return;
  S.advOpen = Object.assign({}, S.advOpen, { [d.getAttribute('data-adv')]: d.open });
}, true);

/* انتخابگرها: هر عنصری که data-set دارد، همان لحظه در وضعیت می‌نشیند */
document.addEventListener('change', (e) => {
  const setEl = e.target.closest('[data-set]');
  if (!setEl) return;
  S[setEl.getAttribute('data-set')] = setEl.value;
  render();
});

/* ردیف ۲۰۵: تیک‌های «ثبت موقت» در فهرست پیگیری (پنجره دوباره ساخته می‌شود، نه صفحه) */
document.addEventListener('change', (e) => {
  const box = e.target.closest('[data-issue-pick]');
  if (!box) return;
  if (!(S.issuePicked instanceof Set)) S.issuePicked = new Set();
  if (box.getAttribute('data-issue-pick') === 'all') {
    const ids = importIssueRows().filter(importIssueCanTemp).map(r => Number(r.id));
    ids.forEach(n => (box.checked ? S.issuePicked.add(n) : S.issuePicked.delete(n)));
  } else {
    const n = Number(box.value);
    if (box.checked) S.issuePicked.add(n); else S.issuePicked.delete(n);
  }
  actImportIssues();
});

/**
 * ردیف ۲۰۵ — «ثبت موقت در لیست» برای ردیف‌های پیگیری (همان قاعدهٔ UserDirectory.addTemporary
 * برنامه): نام لازم است؛ کد ملی/همراهی که درست نیست یا مال کاربر دیگری است، و همراه/کد ملیِ
 * نادرست والدین، ثبت نمی‌شوند و روی ردیف پیگیری برای تکمیل می‌مانند. ردیفی که در سامانه هست
 * یا قبلاً ثبت موقت شده رد می‌شود (هرگز کاربر تکراری ساخته نمی‌شود).
 */
function issueTempRegister(rows) {
  const why = new Set();
  let done = 0, skipped = 0;
  const fieldSchool = isFieldSchoolNow();
  const classMap = new Map(list('classes').filter(c => String(c.kind || '') !== 'group').map(c => [impNorm(c.name), c]));
  for (const r of rows) {
    if (!importIssueCanTemp(r)) { skipped++; why.add('در سامانه هست'); continue; }
    const d = Object.assign({}, r.data || {}, r.draft || {});
    const name = String(d.full_name || [d.first_name, d.last_name].filter(x => String(x || '').trim()).join(' ') || r.name || '').replace(/\s+/g, ' ').trim();
    if (!name || /\d/.test(name)) { skipped++; why.add('نام ندارد'); continue; }
    const users = list('users');
    const used = (k, v) => users.some(u => digitsOnly(u[k] || '') === v);
    let nid = digitsOnly(d.national_id || r.national_id || '');
    if (nid && (!impValidNid(nid) || used('national_id', nid))) nid = '';
    let phone = mobile11(d.phone || r.phone || '');
    if (!/^09\d{9}$/.test(phone) || used('phone', phone)) phone = '';
    const grade = String(d.new_grade || d.grade || '').trim();
    const branch = String(d.new_branch || d.field || '').trim();
    let classId = Number(d.class_id) || null;
    if (classId && !byId('classes', classId)) classId = null;
    if (!classId && !fieldSchool && d.new_class) { const c = classMap.get(impNorm(d.new_class)); if (c) classId = c.id; }
    const row = { name, role: d.role || 'student', national_id: nid, phone, class_id: classId, active: 1, school_id: 1 };
    if (grade) row.grade = grade;
    if (branch) row.field = branch;
    IMP_EXTRA_FIELDS.forEach(k => {
      const v = d[k];
      if (v === undefined || v === null || String(v).trim() === '' || row[k] !== undefined) return;
      if (/_nid$/.test(k)) { const z = digitsOnly(v); if (impValidNid(z)) row[k] = z; return; }
      if (/_phone$/.test(k)) { const m = mobile11(v); if (/^09\d{9}$/.test(m) && m !== phone) row[k] = m; return; }
      row[k] = typeof v === 'string' ? v.trim() : v;
    });
    Object.keys(d).forEach(k => { if (/^x_/.test(k) && String(d[k] || '').trim()) row[k] = String(d[k]).trim(); });
    if (d.birth_date) { const b = impAnyDate(d.birth_date); if (b) row.birth_date = b; }
    if (row.role === 'student' && !classId && !grade) row.followup_reason = 'ثبت موقت — پایه/رشته هنوز معلوم نیست';
    const created = putLocal('users', row);
    putLocal('import_issues', Object.assign({}, r, { temp_user_id: created.id, draft_at: new Date().toISOString() }));
    done++;
  }
  S.creds = undefined;
  return { done, skipped, why: [...why] };
}

/* تیک‌های انتخاب کاربر (برای حذف دسته‌ای) */
document.addEventListener('change', (e) => {
  const box = e.target.closest('[data-pick]');
  if (!box) return;
  if (!(S.picked instanceof Set)) S.picked = new Set();
  if (box.getAttribute('data-pick') === 'all') {
    const ids = [...document.querySelectorAll('[data-pick="user"]')].map(i => Number(i.value));
    ids.forEach(n => (box.checked ? S.picked.add(n) : S.picked.delete(n)));
  } else {
    const n = Number(box.value);
    if (box.checked) S.picked.add(n); else S.picked.delete(n);
  }
  render();
});

/* نگاشت ستون‌های فایل در ورود دسته‌ای (بدون بازسازی صفحه) */
document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-imp-map]');
  if (!sel || !S.imp) return;
  const idx = Number(sel.getAttribute('data-imp-map'));
  if (!Array.isArray(S.imp.map)) S.imp.map = [];
  if (sel.value === '__custom__') {
    /* ستونی که در فهرست نیست: مدیر خودش نامش را می‌نویسد */
    const label = prompt('این ستون چه چیزی است؟ (مثلاً «شغل مادر»، «شمارهٔ پرونده»)', '');
    const nm = String(label || '').replace(/\s+/g, ' ').trim();
    if (!nm) { sel.value = S.imp.map[idx] || ''; return; }
    const key = impCustomKey(nm);
    impSaveCustomLabel(key, nm);
    S.imp.map[idx] = key;
    sel.innerHTML = `<option value="${key}" selected>✏️ ${nm}</option>` + sel.innerHTML;
    sel.value = key;
    toast('ستون «' + nm + '» به فیلدهای دلخواه اضافه شد', 'ok');
    return;
  }
  S.imp.map[idx] = sel.value;
});

/* پایه در مرحلهٔ ۱: تا پایه انتخاب نشود، «بعدی» فعال نیست */
document.addEventListener('change', (e) => {
  const box = e.target.closest('input[name="imp-grade"]');
  if (!box) return;
  const form = box.closest('form');
  if (!form) return;
  const any = Array.from(form.querySelectorAll('input[name="imp-grade"]')).some(b => b.checked);
  const next = form.querySelector('button[type="submit"], .btn.primary.block');
  if (next) next.disabled = !any;
  const hint = form.querySelector('[data-imp-grade-hint]');
  if (hint) hint.style.display = any ? 'none' : 'block';
});

/* دیالوگ‌ها فقط با ✕ یا تکمیل فرم بسته می‌شوند؛ Escape عمداً آن‌ها را نمی‌بندد. */
/* ══════════════ «زنده» بودن همهٔ کنش‌ها ══════════════════════════════
   شکایت کاربر: «وقتی گزینه‌ای را می‌زنیم هیچ واکنشی نشان نمی‌دهد».
   راه‌حل: هر کلیک بی‌درنگ نشانه می‌گیرد — دکمه فشرده می‌شود، نشانگر
   چرخان روی خودِ دکمه می‌آید، نوار باریک بالای صفحه روشن می‌شود و تا
   تمام‌شدن کار می‌چرخد. هیچ کنشی هم بدون گزارش تمام نمی‌شود. */
let LIVE_COUNT = 0;
function liveBar(on) {
  const bar = document.getElementById('live-bar');
  if (bar) bar.classList.toggle('on', on);
  document.body.style.cursor = on ? 'progress' : '';
}
/* آیکونِ خودِ دکمه هم بچرخد (درخواست کاربر: «آیکون بررسی دوباره بچرخه»).
   ایموجیِ ابتدای متن را در یک span می‌گذاریم و پس از پایان کار برمی‌گردانیم؛
   هیچ متن یا ساختاری از دکمه از دست نمی‌رود. */
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\u2190-\u21FF]/u;
function liveSpinIcon(el) {
  if (!el || !el.childNodes || el.querySelector('.spin')) return null;
  try {
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== 3) continue;
      const txt = n.nodeValue || '';
      const i = txt.search(EMOJI_RE);
      if (i < 0) continue;
      const cp = String.fromCodePoint(txt.codePointAt(i));
      const vs = txt.slice(i + cp.length, i + cp.length + 1);
      const extra = (vs === '\uFE0F' || vs === '\u200D') ? vs : '';
      const before = txt.slice(0, i);
      const after = txt.slice(i + cp.length + extra.length);
      const span = document.createElement('span');
      span.className = 'spin';
      span.textContent = cp + extra;
      const head = document.createTextNode(before);
      const tail = document.createTextNode(after);
      el.replaceChild(head, n);
      head.parentNode.insertBefore(span, head.nextSibling);
      span.parentNode.insertBefore(tail, span.nextSibling);
      return () => {
        try {
          head.nodeValue = txt;
          if (span.parentNode) span.parentNode.removeChild(span);
          if (tail.parentNode) tail.parentNode.removeChild(tail);
        } catch (e) { /* noop */ }
      };
    }
  } catch (e) { /* noop */ }
  return null;
}

function liveBegin(el) {
  const act = el && el.getAttribute ? String(el.getAttribute('data-act') || '') : '';
  const noBusy = /^(modal-bg|modal-close|nav|go)$/.test(act);
  if (el && !noBusy && !el.classList.contains('is-busy')) el.classList.add('is-busy');
  /* ردیف/FE-01: کلیک کیبورد روی دکمهٔ در حال اجرا (focus + Enter) از pointer-events:none
     بی‌خبر است؛ پس خودِ عنصر هم قفل می‌شود: disabled + aria-busy تا هم منطق هم اعلام
     دسترس‌پذیری بداند «در حال پردازش» است. modal-close/nav همیشه آزاد می‌مانند. */
  let disabledSet = false, ariaSet = false;
  if (el && !noBusy) {
    if ('disabled' in el && !el.disabled) { el.disabled = true; disabledSet = true; }
    if (el.setAttribute && el.getAttribute && el.getAttribute('aria-busy') !== 'true') { el.setAttribute('aria-busy', 'true'); ariaSet = true; }
  }
  const restoreIcon = noBusy ? null : liveSpinIcon(el);
  LIVE_COUNT += 1;
  liveBar(true);
  const startedAt = Date.now();
  let done = false, visualDone = false;
  const finishVisual = () => {
    if (visualDone) return;
    visualDone = true;
    LIVE_COUNT = Math.max(0, LIVE_COUNT - 1);
    if (!LIVE_COUNT) liveBar(false);
    if (restoreIcon) { try { restoreIcon(); } catch (e) { /* noop */ } }
  };
  const finish = () => {
    if (done) return;
    done = true;
    /* نمایش حداقل نیم‌ثانیه؛ قفل فقط با پایان واقعی عملیات برداشته شود. */
    const wait = Math.max(0, 520 - (Date.now() - startedAt));
    const reveal = () => {
      finishVisual();
      if (el && el.classList) {
        el.classList.remove('is-busy');
        if (disabledSet) el.disabled = false;
        if (ariaSet && el.removeAttribute) el.removeAttribute('aria-busy');
        el.classList.add('done-flash');
        setTimeout(() => { try { el.classList.remove('done-flash'); } catch (e) { /* noop */ } }, 450);
      }
    };
    if (wait) setTimeout(reveal, wait); else reveal();
  };
  /* پس از ۱۵ ثانیه فقط نشانگر سراسری را متوقف کن؛ درخواست ممکن است هنوز
     در جریان باشد. بازکردن قفل در اینجا اجازهٔ ارسال تکراری می‌دهد. */
  const guard = setTimeout(finishVisual, 15000);
  return () => { clearTimeout(guard); finish(); };
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  /* ردیف/FE-01: دکمه‌ای که کنش قبلی‌اش در جریان است — با ماوس یا با کیبورد —
     دوباره اجرا نمی‌شود. modal-close/nav همیشه باز می‌مانند. */
  const actNow = String(el.getAttribute('data-act') || '');
  if (el.classList && el.classList.contains('is-busy') && !/^(modal-bg|modal-close|nav|go)$/.test(actNow)) return;
  const done = liveBegin(el);
  /* بدنهٔ کنش همان‌جا و هم‌زمان اجرا می‌شود (مثل قبل) تا هیچ واکنشی
     عقب نیفتد؛ فقط نشانگر و خطاگیری اضافه شده است. */
  let running;
  try { running = handleActionClick(e, el); }
  catch (err) {
    try { console.error(err); } catch (x) { /* noop */ }
    toast('انجام نشد: ' + friendlyError(err), 'err');
  }
  Promise.resolve(running)
    .catch((err) => {
      try { console.error(err); } catch (x) { /* noop */ }
      toast('انجام نشد: ' + friendlyError(err), 'err');
    })
    .then(done, done);
});

async function handleActionClick(e, el) {
  const act = el.getAttribute('data-act');
  const id = el.getAttribute('data-id');
  /* گارد کنش: کنش مدیریتی با نقش دیگر اجرا نمی‌شود (مثل p2) */
  if (typeof window.authzCanAct === 'function' && !window.authzCanAct(act, S.role || (S.user && S.user.role))) {
    toast('این کار برای نقش شما مجاز نیست', 'err');
    return;
  }
  /* کنش‌های برنامهٔ هفتگی (client/schedule.js) */
  if (window.SCHED_ACTIONS && typeof window.SCHED_ACTIONS[act] === 'function') {
    return window.SCHED_ACTIONS[act](el, id, e);
  }
  /* کنش‌های «سلامت داده» (client/diag.js) */
  if (window.DIAG_ACTIONS && typeof window.DIAG_ACTIONS[act] === 'function') {
    return window.DIAG_ACTIONS[act](el, id, e);
  }

  switch (act) {
    case 'dash-cohort': if (typeof dashCohortModal === 'function') dashCohortModal(el.getAttribute('data-key')); return;
    case 'dash-room': if (typeof dashRoomModal === 'function') dashRoomModal(el.getAttribute('data-id')); return;
    case 'modal-close': S.schedPendingSlot = null; closeModal(); return;
    case 'whats-new-all': showReleaseHistory(); return;
    /* ردیف ۱۷۹: روشن ← تاریک ← سیستم (فقط همین مرورگر) */
    case 'theme-cycle': setThemeMode(nextThemeMode(themeMode())); render(); return;
    /* کلیک بیرون از کادر هیچ‌وقت دیالوگ را نمی‌بندد؛ فقط ✕ یا تکمیل فرم. */
    case 'modal-bg': return;
    case 'retry': boot(); return;
    case 'cloud-phone-check': {
      if (PHONE_MODE) { toast('این بررسی روی رایانهٔ مدرسه انجام می‌شود — روی گوشی لازم نیست', 'ok'); return; }
      S._cloudBusy = true; S.phoneCheck = null; render();
      try {
        const r = await api('/api/admin/cloud/phone-check', { method: 'POST', body: {} });
        S.phoneCheck = r;
        S.server.cloudReady = !!(r.bucket) && !!r.ok;
        toast(r.ok ? 'دسترسی گوشی درست شد ✅' : 'هنوز کامل نشد — پایین را ببینید', r.ok ? 'ok' : 'err');
      } catch (e) {
        S.phoneCheck = { ok: false, steps: [{ step: 'request', ok: false, error: e.message }] };
        toast('بررسی انجام نشد: ' + e.message, 'err');
      } finally {
        S._cloudBusy = false;
        if (S.route !== 'cloud') S.route = 'cloud';
        render();
      }
      return;
    }
    case 'phone-diagnose': {
      const box = document.getElementById('diag-out');
      if (box) box.innerHTML = '<div class="muted">در حال بررسی…</div>';
      try {
        const inp = document.querySelector('form[data-form="phone-login"] input[name=phone]');
        const steps = await window.PayeshPhone.diagnose(inp ? inp.value : '');
        if (box) box.innerHTML = steps.map(s => `<div>${s.ok ? '✅' : '❌'} ${s.text}${s.detail ? ' — <span class="ltr small">' + s.detail + '</span>' : ''}</div>`).join('');
      } catch (e) {
        if (box) box.innerHTML = '<div>❌ ' + (e.message || e) + '</div>';
      }
      return;
    }
    case 'user-edit': actUserEdit(id); return;
    case 'user-delete': {
      const u = byId('users', Number(id));
      if (!u) return;
      const isStudent = u.role === 'student';
      const kidsParents = isStudent
        ? [...new Set(list('parent_links').filter(l => Number(l.student_id) === Number(u.id)).map(l => Number(l.parent_id)).filter(Boolean))]
            .map(pid => byId('users', pid)).filter(Boolean).map(p => p.name)
        : [];
      const msg = isStudent
        ? 'دانش‌آموز «' + u.name + '» حذف شود؟' + (kidsParents.length ? '\nولیِ او هم (' + kidsParents.join('، ') + ') اگر فرزند دیگری نداشته باشد حذف می‌شود.' : '') + '\nاین کار قابل بازگشت نیست.'
        : 'کاربر «' + u.name + '» حذف شود؟ این کار قابل بازگشت نیست.';
      if (!confirm(msg)) return;
      try {
        const removedParents = isStudent ? await deleteStudentWithParents(u.id) : [];
        if (!isStudent) await deleteUserEverywhere(u.id);
        if (S.picked) S.picked.delete(Number(u.id));
        saveCache(); render();
        await flushQueue();
        toast('کاربر حذف شد' + (removedParents.length ? ' · ولی هم حذف شد: ' + removedParents.join('، ') : ''), 'ok');
      } catch (e) { toast('حذف نشد: ' + friendlyError(e), 'err'); }
      return;
    }
    case 'pair-refresh': { await actPairCode(el.getAttribute('data-id'), true); return; }
    case 'scan-open': { location.hash = '#/scan'; return; }
    case 'scan-camera': {
      if (typeof window.scanNativeAvailable === 'function' && window.scanNativeAvailable()) {
        try { window.PayeshNative.scanQr(); return; } catch (e) { /* می‌رویم سراغ مرورگر */ }
      }
      if (typeof window.scanLiveCamera === 'function') window.scanLiveCamera();
      return;
    }
    case 'scan-gallery': {
      try {
        if (window.PayeshNative && window.PayeshNative.pickQr) { window.PayeshNative.pickQr(); return; }
      } catch (e) { /* بی‌صدا */ }
      if (typeof window.scanPickFile === 'function') window.scanPickFile(false);
      return;
    }
    case 'scan-stop': { if (typeof window.scanStopCamera === 'function') window.scanStopCamera(); return; }
    case 'user-full': { actUserFull(el.getAttribute('data-id')); return; }
    case 'user-creds': { actUserCreds(el.getAttribute('data-id')); return; }
    case 'creds-delete': {
      const cu = byId('users', Number(id));
      if (!cu) return;
      const isStu = cu.role === 'student';
      const kids = isStu
        ? [...new Set(list('parent_links').filter(l => Number(l.student_id) === Number(cu.id)).map(l => Number(l.parent_id)).filter(Boolean))]
            .map(pid => byId('users', pid)).filter(Boolean).map(p => fullName(p))
        : [];
      const msg = isStu
        ? 'دانش‌آموز «' + fullName(cu) + '» و حساب کاربری‌اش حذف شود؟' + (kids.length ? '\nولیِ او هم (' + kids.join('، ') + ') اگر فرزند دیگری نداشته باشد حذف می‌شود.' : '') + '\nاین کار قابل بازگشت نیست.'
        : 'حساب «' + fullName(cu) + '» حذف شود؟ این کار قابل بازگشت نیست.';
      if (!confirm(msg)) return;
      try {
        const removedParents = isStu ? await deleteStudentWithParents(cu.id) : [];
        if (!isStu) await deleteUserEverywhere(cu.id);
        if (S.picked) S.picked.delete(Number(cu.id));
        closeModal(); saveCache(); render();
        await flushQueue();
        toast('حساب حذف شد' + (removedParents.length ? ' · ولی هم حذف شد: ' + removedParents.join('، ') : ''), 'ok');
      } catch (e) { toast('حذف نشد: ' + friendlyError(e), 'err'); }
      return;
    }
    case 'user-pick-pw': {
      const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
      let out = '';
      for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
      const field = document.querySelector('form[data-form="user-creds"] input[name="password"]');
      if (field) { field.value = out; field.focus(); field.select(); }
      return;
    }
    case 'user-auto-pw': {
      const u = byId('users', Number(id));
      if (!u) return;
      if (!PHONE_MODE) {
        try {
          const r = await api('/api/admin/users/' + u.id, { method: 'PATCH', body: { auto_password: true } });
          if (!r.ok) throw new Error(r.error === 'no_national_id' ? 'کد ملی این کاربر ثبت نشده' : (r.error || 'خطا'));
          toast(u.name + ' آمادهٔ ورود از گوشی شد — رمز: ' + (r.password || 'کد ملی'), 'ok');
          S.creds = undefined;
          await syncNow(true); render();
        } catch (e) { toast('انجام نشد: ' + friendlyError(e), 'err'); }
      } else {
        toast('این کار روی رایانهٔ مدرسه انجام می‌شود — روی گوشی لازم نیست', 'ok');
      }
      return;
    }
    case 'user-password': {
      const u = byId('users', Number(id));
      if (!u) return;
      const pw = prompt('رمز عبور جدید برای «' + u.name + '» (حداقل ۴ نویسه):');
      if (pw === null) return;
      if (String(pw).length < 4) return toast('رمز کوتاه است', 'err');
      try {
        const r = await api('/api/admin/users/' + u.id + '/password', { method: 'POST', body: { password: String(pw) } });
        /* F‑01: رمز خام روی دیسک محلی نمی‌نشیند؛ فقط نمایشِ همان لحظه */
        if (S.creds && S.creds[u.id]) S.creds[u.id] = Object.assign({}, S.creds[u.id], { password: String(pw) });
        else S.creds = undefined;
        if (r && r.password && S.creds) S.creds[u.id] = Object.assign({}, S.creds[u.id], { password: String(r.password) });
        toast('رمز تازه ثبت شد: ' + (r && r.password ? r.password : String(pw)) + (u.phone ? ' — ورود با ' + u.phone : ' — شمارهٔ همراه لازم است'), 'ok');
        await syncNow(true); render();
      } catch (e) { toast('ثبت نشد: ' + friendlyError(e), 'err'); }
      return;
    }
    case 'claim-open':
      S.claimOpen = true;
      S.claimPhone = '';
      if (S.server && S.user && S.user.phone) S.claimPhone = S.user.phone;
      renderPair(); return;
    case 'login-mode':
      S.loginMode = el.getAttribute('data-id') === 'pair' ? 'pair' : 'password';
      renderPair(); return;
    case 'pair-here': {
      const code = pairCodeFromHash() || linkPairCode();
      if (!code) return toast('کد پیوند پیدا نشد — آن را دستی وارد کنید', 'err');
      return pairWithCode(code);
    }
    case 'forget-device':
      localStorage.removeItem('payesh.device'); localStorage.removeItem('payesh.session');
      /* ردیف ۷۴ وب: فراموشی دستگاه = بازنشانی کامل وضعیت پایدار؛ نوشته‌های
         ارسال‌نشدهٔ بی‌صاحب هم با انتخاب آگاهانهٔ کاربر پاک می‌شوند (مسیر
         گشایش بلاک وقتی صاحب صف دیگر در دسترس نیست). */
      for (const k of ['payesh.state.owner', 'payesh.state.blocked', 'payesh.queue', 'payesh.review'].concat(STATE_OWNER_KEYS)) localStorage.removeItem(k);
      S.queue = []; S.review = []; S.lastSync = ''; _stateBlocked = false;
      S.deviceToken = ''; S.session = ''; S.user = null; S.role = null;
      renderPair(); return;
    case 'lock': lockApp(); return;
    case 'sync': await syncNow(false); return;
    case 'net-refresh': await loadNetwork(true); render(); return;
    case 'tunnel-refresh': {
      S.tunnelBusy = true; render();
      try {
        const t = await api('/api/admin/tunnel?force=1');
        S.network = Object.assign({}, S.network, { public: t });
        toast(t.public_url ? 'آدرس عمومی فعال است' : 'آدرس عمومی فعال نیست', t.public_url ? 'ok' : 'err');
      } catch (err) { toast('بازبینی ناموفق: ' + err.message, 'err'); }
      S.tunnelBusy = false; render(); return;
    }
    case 'tunnel-enable': {
      S.tunnelBusy = true; render();
      toast('در حال ساخت آدرس عمومی…');
      try {
        const r = await api('/api/admin/tunnel', { method: 'POST', body: { action: 'enable' } });
        if (!r.ok) {
          const msg = r.error === 'tailscale_not_installed' ? 'Tailscale نصب نیست'
            : r.error === 'tailscale_not_logged_in' ? 'اول وارد Tailscale شوید'
            : 'فعال‌سازی ناموفق: ' + (r.detail || r.error || '');
          toast(msg, 'err');
        } else {
          S.server.publicUrl = r.url;
          toast('آدرس عمومی فعال شد: ' + r.url, 'ok');
        }
      } catch (err) { toast('ناموفق: ' + err.message, 'err'); }
      await loadNetwork(true);
      S.tunnelBusy = false; render(); return;
    }
    case 'tunnel-off': {
      if (!confirm('دسترسی از اینترنت قطع شود؟ بعد از این، برنامه فقط داخل شبکهٔ مدرسه باز می‌شود.')) return;
      S.tunnelBusy = true; render();
      try {
        await api('/api/admin/tunnel', { method: 'POST', body: { action: 'off', tailscale_too: true } });
        S.server.publicUrl = null;
        toast('دسترسی اینترنتی قطع شد', 'ok');
      } catch (err) { toast(err.message, 'err'); }
      await loadNetwork(true);
      S.tunnelBusy = false; render(); return;
    }
    case 'tunnel-login': {
      try {
        const r = await api('/api/admin/tunnel', { method: 'POST', body: { action: 'login' } });
        if (r.ok) toast(r.message || 'مرورگر برای ورود باز شد', 'ok');
        else if (r.download) { window.open(r.download, '_blank'); toast('Tailscale را نصب کنید و دوباره برگردید', 'ok'); }
        else toast('ناموفق: ' + (r.detail || r.error || ''), 'err');
      } catch (err) { toast(err.message, 'err'); }
      setTimeout(() => { loadNetwork(true).then(render); }, 4000);
      return;
    }
    case 'outbox-sync': {
      toast('در حال بررسی صندوقچه…');
      const r = await loadOutbox(false);
      if (!r) toast('صندوقچه در دسترس نیست — اینترنت را بررسی کنید', 'err');
      else if (r.pending) toast(fa(r.pending) + ' ثبت هنوز منتظر است', 'err');
      else toast('همه‌چیز اعمال شده است', 'ok');
      render();
      return;
    }
    case 'copy-url': {
      const url = el.getAttribute('data-id') || '';
      try { await navigator.clipboard.writeText(url); toast('آدرس کپی شد', 'ok'); }
      catch (e) { toast(url, 'ok'); }
      return;
    }
    case 'transfer': {
      try {
        const r = await api('/api/auth/transfer', { method: 'POST' });
        if (!r.public_url) return toast('آدرس رسمی تنظیم نشده — از مدیر بخواهید', 'err');
        location.href = r.public_url + '/#/transfer/' + r.code;
      } catch (err) { toast('انتقال ناموفق: ' + err.message, 'err'); }
      return;
    }
    case 'goto-network': go('network'); return;
    case 'goto': go(el.getAttribute('data-route')); return;
    /* «داشبورد کوییک»: جابه‌جایی بین سه صحنه و ورق‌زدن ماه تقویم */
    case 'board-mode': {
      const m = String(el.getAttribute('data-mode') || 'finance');
      S.boardMode = (m === 'fitness' || m === 'admin' || m === 'finance') ? m : 'finance';
      render(); return;
    }
    case 'board-month': {
      const dir = Number(el.getAttribute('data-dir') || 0) === 1 ? 1 : -1;
      S.boardMonthOffset = Math.max(-24, Math.min(24, Number(S.boardMonthOffset || 0) + dir));
      render(); return;
    }
    case 'print': window.print(); return;
    case 'update-check': await checkUpdate(false); render(); return;
    case 'update-now': await updOneClick(); return;
    case 'update-download': await updDownload(); return;
    case 'update-install': await updInstall(); return;
    case 'update-state': await loadUpdState(); render(); return;
    case 'update-apply': await applyUpdate(); return;
    case 'update-fetch': await applyRemoteUpdate(); return;
    case 'upd-retry': {
      try {
        const h = await fetchTimeout(apiUrl('/api/health'), { cache: 'no-store' }, 5_000).then(r => r.json());
        if (h && h.ok) { location.reload(); return; }
      } catch (e) { /* noop */ }
      try { await fetch(apiUrl('/api/admin/update/restart'), { method: 'POST', headers: { authorization: 'Bearer ' + S.session } }); } catch (e) { /* noop */ }
      updateOverlay('دوباره تلاش شد', 'چند لحظه صبر کنید…');
      setTimeout(() => location.reload(), 4000);
      return;
    }
    case 'update-recheck': await loadRemoteUpdate(true); render(); return;
    case 'update-rollback': await rollbackUpdate(); return;
    case 'update-later': {
      try { localStorage.setItem('payesh.upd.dismiss', String((S.remote && S.remote.remote_version) || '')); } catch (e) { /* noop */ }
      updateTopChrome(); render(); return;
    }
    case 'update-auto':
    case 'update-autoapply': {
      const key = el.getAttribute('data-act') === 'update-auto' ? 'auto' : 'auto_apply';
      try {
        await api('/api/admin/update/settings', { method: 'POST', body: { [key]: !!el.checked } });
        if (S.remote) S.remote[key] = !!el.checked;
        toast(el.checked ? 'روشن شد' : 'خاموش شد', 'ok');
      } catch (err) { el.checked = !el.checked; toast(err.message, 'err'); }
      return;
    }

    case 'att-all': {
      const status = el.getAttribute('data-status');
      const page = document.querySelectorAll('.att-row');
      if (S.attDraft) { S.attDraft.map.clear(); page.forEach(r => S.attDraft.map.set(Number(r.getAttribute('data-sid')), status)); }
      render(); return;
    }
    case 'att-set': {
      const row = el.closest('.att-row');
      const sid = Number(row.getAttribute('data-sid'));
      const status = el.getAttribute('data-s');
      if (!S.attDraft) S.attDraft = { key: '', map: new Map() };
      S.attDraft.map.set(sid, status);
      /* به‌روزرسانی سریع بدون رندر کل صفحه */
      row.querySelectorAll('.att-btn').forEach(b => {
        b.className = 'att-btn' + (b.getAttribute('data-s') === status
          ? ({ present: ' on-p', absent: ' on-a', late: ' on-l', early_exit: ' on-e' })[status] : '');
      });
      return;
    }
    case 'att-save':
      await actAttendanceSave(Number(el.getAttribute('data-class')), el.getAttribute('data-bell'));
      return;

    case 'grade-reload': {
      const c = Number($('#g-class').value), s = Number($('#g-subject').value), t = $('#g-term').value;
      S.gradeSel = { class: c, subject: s, term: t };
      S.gradeDraft = null; render(); return;
    }
    case 'grade-save': await actGradeSave(); return;
    case 'dayoff-add': actDayOffAdd(); return;
    /* ردیف ۱۹۷ (Q12 / F21): تقویم امتحان — فقط مدیر */
    case 'exam-add': actExamAdd(); return;
    case 'exam-delete': {
      const r = byId('exams', Number(el.getAttribute('data-id')));
      if (!r || !confirm('امتحان «' + examLabel(r) + '» در ' + jdate(r.date) + ' حذف شود؟')) return;
      removeLocal('exams', r.id); saveCache(); render(); await flushQueue();
      toast('حذف شد', 'ok'); return;
    }
    case 'dayoff-delete': {
      const r = byId('calendar', Number(el.getAttribute('data-id')));
      if (!r || !confirm('اعلام ' + (DAY_OFF_FA[r.kind] || '') + ' ' + jdate(r.date) + ' لغو شود؟')) return;
      removeLocal('calendar', r.id); saveCache(); render(); await flushQueue();
      toast('لغو شد', 'ok'); return;
    }

    case 'role-filter': S.roleFilter = el.getAttribute('data-role'); S.gradeFilter = S.branchFilter = ''; render(); return;
    case 'sched-class': S.schedClass = Number(el.getAttribute('data-id')); render(); return;
    case 'pair-code': await actPairCode(id); return;
    case 'user-add': actUserAdd(); return;
    case 'import-open': actImport(); return;
    case 'issues-open': actImportIssues(); return;
    case 'issue-done': {
      const row = byId('import_issues', Number(id));
      if (!row) return;
      putLocal('import_issues', Object.assign({}, row, { status: 'done', closed_at: new Date().toISOString() }));
      saveCache(); render();
      toast('از فهرست پیگیری برداشته شد', 'ok');
      actImportIssues();
      await flushQueue();
      return;
    }
    case 'issue-fix': {
      const row = byId('import_issues', Number(id));
      if (!row) return;
      /* ردیف ۲۰۵: ردیفِ ثبت‌موقت‌شده ⇒ همان کاربرِ ثبت‌شده ویرایش می‌شود، نه کاربر تازه (تکراری) */
      if (row.temp_user_id && byId('users', Number(row.temp_user_id))) { actUserFull(String(row.temp_user_id)); return; }
      const d = row.data || {};
      /* فرم کاربر با همان اطلاعاتِ همان ردیف باز می‌شود */
      actUserAdd(Object.assign({}, d, {
        name: d.full_name || row.name || '',
        national_id: d.national_id || row.national_id || '',
        phone: d.phone || row.phone || '',
        role: d.role || 'student',
      }), Number(id));
      return;
    }
    /* ردیف ۲۰۵: «ثبت موقت در لیست» از خود فهرست — یکی یا همهٔ انتخاب‌شده‌ها */
    case 'issue-temp':
    case 'issues-temp': {
      const ids = act === 'issue-temp' ? [Number(id)] : [...(S.issuePicked || new Set())].map(Number);
      const rows = ids.map(n => byId('import_issues', n)).filter(r => r && r.status !== 'done');
      if (!rows.length) return actImportIssues();
      if (rows.length > 1 && !confirm(fa(rows.length) + ' ردیف با همان اطلاعات درستشان در فهرست کاربران ثبت موقت شوند؟ هر ردیف برای تکمیل در پیگیری می‌ماند.')) return;
      const out = issueTempRegister(rows);
      S.issuePicked = new Set();
      saveCache(); render(); actImportIssues();
      toast(out.done ? fa(out.done) + ' نفر ثبت موقت شد' + (out.skipped ? ' — ' + fa(out.skipped) + ' ردیف رد شد (' + out.why.join('، ') + ')' : '') + ' و در پیگیری می‌ماند'
        : 'ثبت موقت نشد — ' + (out.why.join('، ') || 'ردیفی نماند'), out.done ? 'ok' : 'err');
      await flushQueue();
      return;
    }
    case 'issues-clear': {
      const open = list('import_issues').filter(r => r.status !== 'done');
      if (!open.length) return actImportIssues();
      open.forEach(r => putLocal('import_issues', Object.assign({}, r, { status: 'done', closed_at: new Date().toISOString() })));
      saveCache(); render(); actImportIssues();
      toast(fa(open.length) + ' ردیف حل‌شده شد', 'ok');
      await flushQueue();
      return;
    }
    case 'import-back': {
      if (!S.imp) return;
      S.imp.step = Math.max(1, (S.imp.step || 1) - 1);
      renderImportStep();
      return;
    }
    case 'imp-branch-yes':
    case 'imp-branch-no': {
      /* تصمیم مدیر دربارهٔ رشتهٔ شبیه‌هم: ادغام فقط با تأیید او */
      const from = String(el.getAttribute('data-from') || '').trim();
      if (!from) return;
      S.impBranchAsk = S.impBranchAsk || {};
      S.impBranchAsk[from] = el.getAttribute('data-act') === 'imp-branch-yes'
        ? String(el.getAttribute('data-to') || '').trim() : '';
      S.imp.checks = impCheck();
      renderImportStep();
      return;
    }
    case 'imp-recheck': {
      if (!S.imp || !S.imp.rows) return;
      S.imp.checks = impCheck();
      renderImportStep();
      toast('دوباره بررسی شد', 'ok');
      return;
    }
    case 'import-check': {
      if (!S.imp || !S.imp.rows) return;
      S.impBranchAsk = {};                    /* تصمیم‌های فایل قبلی پاک می‌شود */
      S.imp.checks = impCheck();
      S.imp.step = 3;
      renderImportStep();
      return;
    }
    case 'import-apply': {
      if (!S.imp) return;
      const rows = (S.imp.checks || [])
        .filter(c => !(c.errors || []).length && !(c.blocks || []).length)
        .map(c => c.data);
      if (!rows.length) return toast('سطر سالمی برای ثبت نیست — اول ایرادها را اصلاح کنید', 'err');
      const kindImp = ['students', 'teachers', 'grades', 'attendance'].includes(S.imp.kind) ? S.imp.kind : 'students';
      const btn = el; btn.disabled = true;
      busyOverlay('در حال ثبت');
      try {
        await new Promise(r => setTimeout(r, 60));   /* فرصت نمایش نشانگر */
        let result;
        if (PHONE_MODE) {
          result = await importApplyLocal(rows, kindImp, (d, t) => busyUpdate(d, t));
        } else {
          try {
            const r = await api('/api/admin/import', { method: 'POST', body: { kind: kindImp, rows } });
            const cr = Number(r.created || 0), pr = Number(r.parents || 0);
            result = {
              created: cr, updated: Number(r.updated || 0),
              parents: pr, classes: Number(r.classes || 0),
              students: kindImp === 'students' ? Math.max(0, cr - pr) : 0,
              staff: kindImp === 'students' ? 0 : cr,
              marks: (kindImp === 'grades' || kindImp === 'attendance') ? cr : 0,
              errors: r.errors || [], warnings: r.warnings || [],
            };
          } catch (err) {
            /* اگر سیستم مدرسه پاسخ نداد، همان لحظه روی همین دستگاه ساخته
               می‌شوند و در صف می‌مانند تا برسد */
            result = await importApplyLocal(rows, kindImp, (d, t) => busyUpdate(d, t));
          }
          await pullAll().catch(() => {});
        }
        /* ردیف‌هایی که ساخته نشدند یا مشخصاتشان کامل نیست، برای پیگیری
           بعدی در یک فهرست جدا نگه داشته می‌شوند (صفحهٔ کاربران). */
        try {
          const saved = impSaveIssues(S.imp.checks || [], kindImp, S.imp.fileName, result.errors || []);
          S.impSavedIssues = saved.added;
        } catch (e) { S.impSavedIssues = 0; }

        S.imp.step = 4;
        S.imp.result = result;
        S.creds = undefined;   /* رمزهای تازه از سرور خوانده شوند */
        saveCache(); render(); renderImportStep();
        const unit = kindImp === 'grades' ? 'نمره' : kindImp === 'attendance' ? 'حضور' : 'کاربر';
        busyHide();
        toast(fa(result.created || 0) + ' ' + unit + ' ثبت شد'
          + (result.updated ? ' · ' + fa(result.updated) + ' به‌روزرسانی' : ''), (result.created || result.updated) ? 'ok' : 'err');
      } catch (err) {
        busyHide();
        toast('ثبت نشد: ' + friendlyError(err), 'err');
      } finally {
        busyHide();
        if (btn) btn.disabled = false;
      }
      return;
    }
    case 'pick-clear': S.picked = new Set(); render(); return;
    case 'users-bulk-delete': {
      const ids = [...(S.picked || new Set())].map(Number).filter(n => n);
      if (!ids.length) return toast('هیچ کاربری انتخاب نشده', 'err');
      if (!confirm(fa(ids.length) + ' کاربر حذف شوند؟ این کار قابل بازگشت نیست.')) return;
      let n = 0;
      /* ۱) اگر سیستم مدرسه در دسترس است، همان‌جا یک‌جا حذف می‌شود */
      let serverDone = false;
      if (!PHONE_MODE) {
        try {
          const r = await api('/api/admin/users/bulk-delete', { method: 'POST', body: { ids } });
          if (r && r.ok) serverDone = true;
        } catch (e) { /* مسیر محلی/صف */ }
      }
      /* ۲) و در هر حال روی همین دستگاه پاک می‌شود و در صف هم می‌رود */
      for (const idOne of ids) {
        const u = byId('users', idOne);
        if (!u) continue;
        if (u.role === 'student') {
          /* ولی‌ها هم با دانش‌آموز می‌روند (اگر فرزند دیگری نداشته باشند) */
          await deleteStudentWithParents(idOne).catch(() => {
            removeLocal('users', idOne, { sync: !serverDone });
            if (S.data.users) S.data.users.delete(Number(idOne));
          });
        } else {
          removeLocal('users', idOne, { sync: !serverDone });
          if (S.data.users) S.data.users.delete(Number(idOne));
        }
        n += 1;
      }
      if (!serverDone && !PHONE_MODE) {
        /* اگر سرور جواب نداد، حذف‌ها از مسیر صف می‌روند */
        for (const idOne of ids) {
          if (!S.queue.some(op => op.collection === 'users' && Number(op.id) === Number(idOne) && op.type === 'del')) {
            S.queue.push({ uid: uid(), collection: 'users', type: 'del', id: Number(idOne), at: new Date().toISOString() });
          }
        }
        saveQueue();
      }
      S.picked = new Set();
      saveCache(); render();
      await flushQueue();
      toast(fa(n) + ' کاربر حذف شد', 'ok');
      return;
    }
    case 'ann-add': actAnnAdd(); return;
    case 'ann-edit': {
      const a = byId('announcements', Number(id));
      if (!a) return toast('این اطلاعیه پیدا نشد — صفحه را دوباره باز کنید', 'err');
      actAnnAdd(a);
      return;
    }
    case 'ann-delete': {
      const a = byId('announcements', Number(id));
      if (!a) return;
      if (!confirm('اطلاعیهٔ «' + a.title + '» حذف شود؟')) return;
      removeLocal('announcements', a.id);
      saveCache(); render();
      await flushQueue();
      toast('اطلاعیه حذف شد', 'ok');
      return;
    }
    case 'leave-set': {
      const l = byId('leaves', Number(id));
      if (!l) return;
      const st = el.getAttribute('data-status') === 'rejected' ? 'rejected' : 'approved';
      putLocal('leaves', Object.assign({}, l, { status: st, decided_by: S.user.id, decided_at: new Date().toISOString() }));
      saveCache(); render();
      await flushQueue();
      toast(st === 'approved' ? 'درخواست تأیید شد' : 'درخواست رد شد', 'ok');
      return;
    }
    case 'leave-delete': {
      const l = byId('leaves', Number(id));
      if (!l) return;
      if (!confirm('این درخواست مرخصی حذف شود؟')) return;
      removeLocal('leaves', l.id);
      saveCache(); render();
      await flushQueue();
      toast('درخواست حذف شد', 'ok');
      return;
    }
    case 'leave-add': actLeaveAdd(); return;
    case 'leave-att': actLeaveAttachment(id); return;
    /* ردیف ۱۸۷: صف ارجاع مشاور */
    case 'cref-add': actCrefAdd(id, el.getAttribute('data-reason') || ''); return;
    case 'disc-sms': actDiscSms(id); return;
    /* ردیف ۱۹۷ (Q12 / F27، F29): پیام ولی، پاسخ گیرنده، یادداشت مشاور */
    case 'pmsg-add': actPmsgAdd(id); return;
    case 'pmsg-reply': actPmsgReply(id); return;
    case 'cnote-add': actCnoteAdd(id); return;
    /* ردیف ۱۹۷ (Q12 / F19) */
    case 'hw-add': actHwAdd(); return;
    case 'disc-add': actDiscAdd(id); return;
    case 'hw-delete': {
      const h = byId('homework', Number(id));
      if (!h) return;
      if (!confirm('تکلیف «' + (h.title || '') + '» حذف شود؟')) return;
      removeLocal('homework', h.id);
      saveCache(); render();
      await flushQueue();
      toast('تکلیف حذف شد', 'ok');
      return;
    }
    case 'cref-done': {
      const r = byId('counselor_refs', Number(id));
      if (!r) return;
      const note = prompt('یادداشت پیگیری (اختیاری):', r.note || '');
      if (note === null) return;
      putLocal('counselor_refs', Object.assign({}, r, {
        status: 'handled', note: String(note).trim(), handled_by: S.user.id, handled_at: new Date().toISOString(),
      }));
      saveCache(); render();
      await flushQueue();
      toast('ارجاع پیگیری شد', 'ok');
      return;
    }
    case 'mirror-refresh': await actMirrorRefresh(); return;
    case 'mirror-restore': await actMirrorRestore(); return;
    case 'backup-now': await actBackupNow(); return;
    case 'backup-list': await actBackups(); return;
    case 'devices-list': await actDevices(); return;
    case 'audit-list': await actAudit(); return;
    case 'revoke-device':
      try { await api('/api/admin/devices/' + id, { method: 'DELETE' }); toast('دستگاه باطل شد', 'ok'); await actDevices(); }
      catch (err) { toast(err.message, 'err'); }
      return;

    /* ── کلاس‌ها و تعریف‌ها ─────────────────────────────────────── */
    case 'class-add': actClassAdd(); return;
    case 'class-edit': actClassEdit(id); return;
    case 'class-delete': {
      const c = byId('classes', Number(id));
      if (!c) return;
      const kids = list('users').filter(u => rosterStudent(u) && Number(u.class_id) === Number(c.id));
      const msg = kids.length
        ? 'کلاس «' + c.name + '» حذف شود؟ ' + fa(kids.length) + ' دانش‌آموز بدون کلاس می‌شوند (خودشان حذف نمی‌شوند).'
        : 'کلاس «' + c.name + '» حذف شود؟';
      if (!confirm(msg)) return;
      for (const u of kids) putLocal('users', Object.assign({}, u, {
        class_id: null, followup_ack: false,
        followup_reason: typeof isFieldSchoolNow === 'function' && isFieldSchoolNow()
          ? '«' + c.name + '» حذف شد — پایه و رشتهٔ درست را انتخاب کنید'
          : 'کلاس «' + c.name + '» حذف شد — کلاس تازه انتخاب کنید',
      }));
      removeLocal('classes', c.id);
      closeModal(); saveCache(); render();
      await flushQueue();
      toast('کلاس حذف شد', 'ok');
      return;
    }
    case 'class-merge': {
      /* کلاسِ بی‌پایه (که از رشته ساخته شده) را در کلاس درست ادغام می‌کند:
         دانش‌آموزان، نمرات، حضور و برنامهٔ آن منتقل می‌شوند. */
      const src = byId('classes', Number(id));
      if (!src) return;
      const sel = document.getElementById('merge-into-' + id);
      const dst = byId('classes', Number(sel && sel.value));
      if (!dst || Number(dst.id) === Number(src.id)) return toast('کلاس مقصد را انتخاب کنید', 'err');
      if (!confirm('کلاس «' + src.name + '» در «' + dst.name + '» ادغام شود؟ دانش‌آموزان و برنامه‌اش به کلاس مقصد منتقل می‌شوند.')) return;
      let moved = 0;
      for (const u of list('users').filter(x => Number(x.class_id) === Number(src.id))) {
        const patch = Object.assign({}, u, { class_id: dst.id });
        patch.followup_reason = ''; /* ردیف ۲۰۵: خالی، نه حذف (سرور ادغام می‌کند) */
        patch.followup_ack = false;
        putLocal('users', patch);
        moved += 1;
      }
      for (const sg of list('schedule').filter(x => Number(x.class_id) === Number(src.id))) {
        const dup = list('schedule').find(x => Number(x.class_id) === Number(dst.id)
          && Number(x.weekday) === Number(sg.weekday) && Number(x.bell_order) === Number(sg.bell_order));
        if (dup) {
          for (const sb of (S.data.substitutions ? list('substitutions').filter(x => Number(x.schedule_id) === Number(sg.id)) : [])) removeLocal('substitutions', sb.id);
          removeLocal('schedule', sg.id);
        } else putLocal('schedule', Object.assign({}, sg, { class_id: dst.id }));
      }
      for (const g of list('grades').filter(x => Number(x.class_id) === Number(src.id))) putLocal('grades', Object.assign({}, g, { class_id: dst.id }));
      for (const a of list('attendance').filter(x => Number(x.class_id) === Number(src.id))) putLocal('attendance', Object.assign({}, a, { class_id: dst.id }));
      removeLocal('classes', src.id);
      saveCache(); render();
      await flushQueue();
      toast('کلاس ادغام شد' + (moved ? ' · ' + fa(moved) + ' دانش‌آموز منتقل شد' : ''), 'ok');
      return;
    }
    case 'room-add': actRoomAdd(); return;
    case 'room-edit': actRoomEdit(el.getAttribute('data-id')); return;
    case 'followup-assign': {
      /* دانش‌آموز ناقص: پایه و رشته را روی خودش می‌نشانیم. در رشته‌محور
         هیچ کلاسی ساخته نمی‌شود (کلاس دستی است)؛ در کلاس‌محور کلاسِ پایه
         ساخته/پیدا می‌شود چون کلاس همان پایه است. */
      const u = byId('users', Number(id));
      if (!u) return;
      const gSel = document.getElementById('fu-grade-' + id);
      const bSel = document.getElementById('fu-branch-' + id);
      const g = String((gSel && gSel.value) || '').trim();
      const b = String((bSel && bSel.value) || '').trim();
      if (!g) return toast('اول پایه را انتخاب کنید', 'err');
      const lvl = (typeof impGradeLevel === 'function') ? impGradeLevel(g) : 0;
      const patch = Object.assign({}, u, { grade: g, field: b || '' });
      if (lvl >= 10) {
        /* رشته‌محور: پایه + رشته کافی است */
        patch.class_id = null;
        if (b && typeof impEnsureLookup === 'function') impEnsureLookup('branch', b);
      } else {
        const cls = ensureGroup(g, '');
        if (cls) patch.class_id = cls.id;
      }
      patch.followup_reason = ''; /* ردیف ۲۰۵: خالی، نه حذف (سرور ادغام می‌کند) */
      patch.followup_ack = false;
      putLocal('users', patch);
      saveCache(); render();
      await flushQueue();
      toast(lvl >= 10
        ? 'پایه و رشته ثبت شد' + (b ? ' — ' + g + ' ' + b : '')
        : ('در «' + ((byId('classes', patch.class_id) || {}).name || g) + '» ثبت شد'), 'ok');
      return;
    }
    case 'followup-ack': {
      /* مدیر می‌گوید همین‌طور بماند؛ دیگر در فهرست پیگیری نمی‌آید */
      const u = byId('users', Number(id));
      if (!u) return;
      putLocal('users', Object.assign({}, u, { followup_ack: true }));
      saveCache(); render();
      await flushQueue();
      toast('از فهرست پیگیری برداشته شد', 'ok');
      return;
    }
    /* ── دفتر هزینهٔ دانش‌آموزی (ردیف ۲۲۲) ───────────────────────── */
    case 'fee-item-add': actFeeItemAdd(); return;
    case 'fee-item-edit': actFeeItemEdit(id); return;
    case 'fee-item-toggle': actFeeItemToggle(id); return;
    case 'fee-item-del': actFeeItemDel(id); return;
    case 'fee-item-waive': {
      const a = byId('fee_assignments', Number(id));
      if (a) { putLocal('fee_assignments', Object.assign({}, a, { status: a.status === 'waived' ? 'open' : 'waived' })); saveCache(); render(); toast(a.status === 'waived' ? 'از بخشودگی خارج شد' : 'تخصیص بخشوده شد', 'ok'); }
      return;
    }
    case 'fee-assign-del': {
      const a = byId('fee_assignments', Number(id));
      if (!a) return;
      const pays = list('fee_payments').filter(x => !x.deleted && Number(x.assignment_id) === Number(a.id));
      if (pays.length) return toast('این تخصیص ' + fa(pays.length) + ' پرداخت ثبت‌شده دارد؛ اول پرداخت‌ها را حذف کنید.', 'err');
      if (!confirm('تخصیص حذف شود؟')) return;
      removeLocal('fee_assignments', a.id); saveCache(); render(); flushQueue();
      return;
    }
    /* ── پنل پیامک (ردیف ۲۲۵) ───────────────────────────────────── */
    case 'sms-preview': actSmsPreview(); return;
    case 'sms-filter': { S.smsFilter = el.getAttribute('data-purpose') || ''; render(); return; }
    case 'def-add': actDefAdd(el.getAttribute('data-kind'), el.getAttribute('data-name')); return;
    case 'def-edit': actDefEdit(id); return;
    case 'def-delete': {
      const r = byId('lookups', Number(id));
      if (!r) return;
      /* هنگام حذف می‌پرسیم: فقط خودش، یا کلاس‌هایش هم بروند، و تکلیف
         دانش‌آموزانِ آن کلاس‌ها چه شود. */
      const linked = list('classes').filter(c => String(r.kind === 'grade' ? c.grade : c.branch || '') === String(r.name));
      const label = LOOKUP_FA[r.kind] || 'مورد';
      if (!linked.length) {
        if (!confirm('«' + r.name + '» از فهرست ' + label + '‌ها حذف شود؟')) return;
        removeLocal('lookups', r.id);
        saveCache(); render();
        await flushQueue();
        toast('حذف شد', 'ok');
        return;
      }
      const ids = new Set(linked.map(c => Number(c.id)));
      const students = list('users').filter(u => rosterStudent(u) && ids.has(Number(u.class_id)));
      const nStu = students.length;
      S.modalTitle = 'حذف ' + label + ' — ' + r.name;
      modal(`<div class="small">این ${label} در <b>${fa(linked.length)} کلاس</b> استفاده شده است:
          ${esc(linked.map(c => c.name).slice(0, 8).join('، '))}${linked.length > 8 ? ' …' : ''}
        </div>
        ${nStu ? `<div class="small" style="margin-top:8px;color:#b45309">در این کلاس‌ها <b>${fa(nStu)} دانش‌آموز</b> هست. تکلیفشان چه شود؟</div>` : ''}
        <div class="small muted" style="margin-top:8px">یک گزینه را انتخاب کنید:</div>
        <button class="btn block" id="del-keep-students" data-act="def-delete-cascade" data-id="${r.id}" style="margin-top:10px">
          ${label} و ${fa(linked.length)} کلاسش حذف شوند — دانش‌آموزان بمانند و به «نیازمند پیگیری» بروند
        </button>
        ${nStu ? `<button class="btn block" id="del-drop-students" data-act="def-delete-students" data-id="${r.id}" style="margin-top:8px;background:#b91c1c;color:#fff">
          ${label}، ${fa(linked.length)} کلاس و ${fa(nStu)} دانش‌آموزش هم حذف شوند
        </button>` : ''}
        <button class="btn block ghost" data-act="def-delete-only" data-id="${r.id}" style="margin-top:8px">
          فقط ${label} از فهرست حذف شود (کلاس‌ها بمانند)
        </button>
        <button class="btn block ghost" data-act="modal-close" style="margin-top:8px">انصراف</button>
        <div class="small muted" style="margin-top:8px">دانش‌آموزانی که می‌مانند حذف نمی‌شوند؛ بی‌کلاس می‌شوند و در صفحهٔ «پیگیری» با دلیل مشخص می‌آیند تا کلاس تازه برایشان انتخاب کنید.</div>`);
      return;
    }
    case 'def-delete-only': {
      const r = byId('lookups', Number(id));
      if (!r) return;
      removeLocal('lookups', r.id);
      closeModal(); saveCache(); render();
      await flushQueue();
      toast('حذف شد', 'ok');
      return;
    }
    case 'def-delete-cascade': {
      const r = byId('lookups', Number(id));
      if (!r) return;
      const linked = list('classes').filter(c => String(r.kind === 'grade' ? c.grade : c.branch || '') === String(r.name));
      const reason = (r.kind === 'grade' ? 'پایهٔ «' : 'رشتهٔ «') + r.name + '» حذف شد — '
        + (typeof isFieldSchoolNow === 'function' && isFieldSchoolNow() ? 'پایه و رشتهٔ درست را انتخاب کنید' : 'کلاس تازه انتخاب کنید');
      let removedClasses = 0, kept = 0;
      for (const c of linked) {
        for (const sg of list('schedule').filter(x => Number(x.class_id) === Number(c.id))) {
          /* جابه‌جای‌های موقت همان زنگ هم پاک می‌شوند */
          for (const sb of (S.data.substitutions ? list('substitutions').filter(x => Number(x.schedule_id) === Number(sg.id)) : [])) removeLocal('substitutions', sb.id);
          removeLocal('schedule', sg.id);
        }
        for (const u of list('users').filter(u2 => Number(u2.class_id) === Number(c.id))) {
          putLocal('users', Object.assign({}, u, { class_id: null, followup_reason: reason, followup_ack: false }));
          kept += 1;
        }
        removeLocal('classes', c.id);
        removedClasses += 1;
      }
      removeLocal('lookups', r.id);
      closeModal(); saveCache(); render();
      await flushQueue();
      toast((LOOKUP_FA[r.kind] || 'مورد') + ' و ' + fa(removedClasses) + ' کلاس حذف شد'
        + (kept ? ' · ' + fa(kept) + ' دانش‌آموز به «نیازمند پیگیری» رفت' : ''), 'ok');
      return;
    }
    case 'def-delete-students': {
      const r = byId('lookups', Number(id));
      if (!r) return;
      const linked = list('classes').filter(c => String(r.kind === 'grade' ? c.grade : c.branch || '') === String(r.name));
      const ids = new Set(linked.map(c => Number(c.id)));
      const students = list('users').filter(u => rosterStudent(u) && ids.has(Number(u.class_id)));
      if (!confirm('«' + r.name + '» با ' + fa(linked.length) + ' کلاس و ' + fa(students.length) + ' دانش‌آموزش حذف شود؟ این کار برگشت‌پذیر نیست.')) return;
      let removedStudents = 0;
      for (const u of students) {
        for (const g of list('grades').filter(x => Number(x.student_id) === Number(u.id))) removeLocal('grades', g.id);
        for (const a of list('attendance').filter(x => Number(x.student_id) === Number(u.id))) removeLocal('attendance', a.id);
        for (const l of list('parent_links').filter(x => Number(x.student_id) === Number(u.id))) removeLocal('parent_links', l.id);
        removeLocal('users', u.id);
        removedStudents += 1;
      }
      for (const c of linked) {
        for (const sg of list('schedule').filter(x => Number(x.class_id) === Number(c.id))) removeLocal('schedule', sg.id);
        removeLocal('classes', c.id);
      }
      removeLocal('lookups', r.id);
      closeModal(); saveCache(); render();
      await flushQueue();
      toast(fa(removedStudents) + ' دانش‌آموز و ' + fa(linked.length) + ' کلاس حذف شد', 'ok');
      return;
    }
    case 'subject-add': actSubjectAdd(); return;
    case 'subject-edit': actSubjectEdit(id); return;
    case 'subject-delete': {
      const sb = byId('subjects', Number(id));
      if (!sb) return;
      const used = list('schedule').filter(x => Number(x.subject_id) === Number(sb.id)).length;
      if (!confirm('درس «' + sb.name + '» حذف شود؟' + (used ? ' (' + fa(used) + ' زنگ برنامه به این درس اشاره دارد)' : ''))) return;
      for (const sg of list('schedule').filter(x => Number(x.subject_id) === Number(sb.id))) removeLocal('schedule', sg.id);
      removeLocal('subjects', sb.id);
      saveCache(); render();
      await flushQueue();
      toast('درس حذف شد', 'ok');
      return;
    }

    case 'originbar-off':
      localStorage.setItem('payesh.originbar.off', (S.server && S.server.publicUrl) || 'none');
      render(); return;
    case 'cloud-edit':
      S.cloudEdit = !S.cloudEdit;
      render(); return;
    case 'cloud-reset': {
      try {
        const r = await api('/api/admin/cloud/reset', { method: 'POST', body: {} });
        await loadCloud(); render();
        toast(r.bucket ? 'به پیش‌فرض برنامه برگشت (صندوقچه: ' + r.bucket + ')' : 'به پیش‌فرض برنامه برگشت', 'ok');
      } catch (e) { toast('برنگشت: ' + e.message, 'err'); }
      return;
    }
    case 'cloud-save': {
      try {
        const r = await api('/api/admin/cloud', { method: 'POST', body: cloudForm() });
        await loadCloud(); render();
        toast(r.configured ? 'ذخیره شد' : 'ذخیره شد — ولی کامل نیست', r.configured ? 'ok' : 'err');
        if (r.configured) {
          /* خودمان CORS را تنظیم می‌کنیم تا کاربر دنبال منوی پنل نگردد */
          try {
            const c = await api('/api/admin/cloud/cors', { method: 'POST', body: {} });
            toast(c.ok ? 'CORS هم خودکار تنظیم شد' : 'CORS خودکار نشد — دکمهٔ تنظیم خودکار CORS را بزن', c.ok ? 'ok' : 'err');
          } catch (e) { /* بی‌صدا */ }
        }
      } catch (err) { toast('ذخیره نشد: ' + err.message, 'err'); }
      return;
    }
    case 'cloud-cors': {
      S._cloudBusy = true; render();
      const box = $('#cloud-out');
      try {
        if (box) box.innerHTML = '<span class="muted">در حال تنظیم خودکار CORS…</span>';
        const r = await api('/api/admin/cloud/cors', { method: 'POST', body: { config: cloudForm() } });
        if (box) {
          box.innerHTML = r.ok
            ? '<b style="color:#15803d">✅ CORS تنظیم شد</b>' +
              (r.origins && r.origins.length ? '<div class="small muted">دامنه‌های مجاز: ' + esc(r.origins.join(' , ')) + '</div>' : '') +
              '<div class="small muted" style="margin-top:4px">حالا «آزمایش از همین دستگاه» را بزن.</div>'
            : '<b style="color:#b91c1c">تنظیم خودکار نشد</b> <span class="muted">' + esc(r.error || '') + '</span>' +
              '<div class="small muted" style="margin-top:4px">یعنی کلید تو اجازهٔ تغییر تنظیمات صندوقچه را ندارد؛ قانون CORS را در پنل دستی بساز (راهنمای پایین صفحه).</div>';
        }
      } catch (err) { if (box) box.innerHTML = '<b style="color:#b91c1c">خطا:</b> ' + esc(err.message); }
      S._cloudBusy = false; return;
    }
    case 'cloud-test': {
      S._cloudBusy = true; render();
      try {
        const r = await api('/api/admin/cloud/test', { method: 'POST', body: { config: cloudForm() } });
        const box = $('#cloud-out'); if (box) box.innerHTML = cloudStepsHtml(r);
      } catch (err) { const box = $('#cloud-out'); if (box) box.innerHTML = '<b style="color:#b91c1c">خطا:</b> ' + esc(err.message); }
      S._cloudBusy = false; return;
    }
    case 'settings-save': {
      const name = ($('#set-name') || {}).value || '';
      try { await api('/api/admin/settings', { method: 'POST', body: { name } }); toast('ذخیره شد', 'ok'); await start(); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }
  }
}

document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el || !el.hasAttribute) return;
  /* فیلد ورود: نام کاربری لاتین دست‌نخورده می‌ماند؛ غیر از آن فقط رقم (ارقام فارسی ⇒ لاتین) */
  if (el.hasAttribute('data-login')) {
    const raw = String(el.value || '');
    const v = /[A-Za-z]/.test(raw) ? raw.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\s+/g, '') : digitsOnly(raw);
    if (v !== el.value) el.value = v;
    return;
  }
  if (!el.hasAttribute('data-digits')) return;
  const v = digitsOnly(el.value);
  if (v !== el.value) el.value = v;
});

/* ══════════ تشخیص کامل کاربر تکراری (هم‌قاعده با 42-self-diagnostics) ══════════
   یک نفر ممکن است به چهار شکل تکرار شود: کد ملی یکسان، شمارهٔ همراه یکسان
   (که نام کاربری است)، نام یکسان + تاریخ تولد/نام پدر/شمارهٔ همراه، و نام
   نزدیک با مشخصات یکسان. */
function userNameKey(n) {
  return String(n || '').toLowerCase()
    .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و').replace(/[ةۀ]/g, 'ه')
    .replace(/[\u064B-\u0652\u0640\u200c]/g, ' ')
    .replace(/\b(سید|سیده|میر|آقا|خانم|جناب|سرکار)\b/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function userDobKey(v) {
  const d = impAnyDate ? impAnyDate(v || '') : String(v || '');
  return String(d || '').slice(0, 10);
}
function findUserDuplicates(row, exceptId) {
  const nid = digitsOnly(row.national_id || '');
  const phone = digitsOnly(row.phone || '');
  const nk = userNameKey(row.name);
  const dob = userDobKey(row.birth_date);
  const father = userNameKey(row.father_name || '');
  const out = { nid: [], phone: [], person: [] };
  list('users').forEach(u => {
    if (exceptId && Number(u.id) === Number(exceptId)) return;
    const un = digitsOnly(u.national_id || '');
    const up = digitsOnly(u.phone || '');
    if (nid && un === nid) { out.nid.push(u); return; }
    if (phone && up === phone) { out.phone.push(u); return; }
    if (!nk || userNameKey(u.name) !== nk) return;
    const sameDob = dob && userDobKey(u.birth_date) === dob;
    const sameFather = father && userNameKey(u.father_name || '') === father;
    const samePhone = phone && up === phone;
    if (sameDob || sameFather || samePhone) out.person.push(u);
  });
  return out;
}
function userDupLabel(u) {
  const bits = [esc(u.name)];
  if (u.role && typeof ROLE_FA !== 'undefined' && ROLE_FA[u.role]) bits.push(ROLE_FA[u.role]);
  if (u.class_id) { try { bits.push(esc(className(u.class_id))); } catch (e) { /* بی‌صدا */ } }
  if (u.phone) bits.push(esc(u.phone));
  return bits.join(' · ');
}
function userDupBanner(f, matched) {
  const list_ = matched.slice(0, 4).map(userDupLabel).join(' | ');
  let box = document.getElementById('user-dup-warn');
  if (!box) {
    box = document.createElement('div');
    box.id = 'user-dup-warn';
    box.className = 'banner info';
    box.style.cssText = 'margin:0 0 10px;display:block';
    const host = (f && f.parentNode) || document.getElementById('modal-root') || document.body;
    if (host) host.insertBefore(box, host.firstChild);
  }
  box.innerHTML = `<div>⚠️ کاربری با همین مشخصات هست: <b>${list_}</b>.`
    + ' اگر همان شخص است، همان را ویرایش کنید. اگر مطمئنید شخص دیگری است، دوباره «ثبت» را بزنید.</div>';
}

/* حذف دانش‌آموز: پیوندهای ولی پاک و ولی‌هایی که فرزند دیگری ندارند هم حذف می‌شوند. */
async function deleteStudentWithParents(studentId) {
  const id = Number(studentId);
  const links = list('parent_links').filter(l => Number(l.student_id) === id);
  const parentIds = [...new Set(links.map(l => Number(l.parent_id)).filter(Boolean))];
  await deleteUserEverywhere(id);
  if (S.data.users) S.data.users.delete(Number(id));
  for (const l of links) {
    removeLocal('parent_links', l.id, { sync: true });
    if (S.data.parent_links) S.data.parent_links.delete(Number(l.id));
  }
  const removedNames = [];
  for (const pid of parentIds) {
    const stillHas = list('parent_links').some(l => Number(l.parent_id) === pid);
    const pu = byId('users', pid);
    if (stillHas || !pu) continue;
    await deleteUserEverywhere(pid);
    if (S.data.users) S.data.users.delete(Number(pid));
    removedNames.push(pu.name);
  }
  return removedNames;
}


/* ردیف ۲۲۵: پنل پیامک — ارسال آزمایشی و دستی (فقط مدیر؛ سرور سقف روزانه می‌گذارد) */
async function handleSmsForm(kind, f) {
  const to = digitsOnly((f.to && f.to.value) || '');
  if (!/^09\d{9}$/.test(to)) return toast('شماره را درست وارد کنید (مثل 09121234567)', 'err');
  if (kind === 'sms-test') {
    try {
      const r = await api('/api/admin/sms/test', { method: 'POST', body: JSON.stringify({ to }) });
      if (r && r.ok) toast('پیامک آزمایشی ارسال شد', 'ok');
      else if (r && r.error === 'sms_disabled') toast('پنل پیامک خاموش است؛ اول پنل مالک آن را وصل کند', 'err');
      else if (r && r.error === 'notify_limit') toast('سقف پیامک امروز این شماره پر شد', 'err');
      else toast('ارسال ناموفق بود', 'err');
    } catch (e) { toast(e.message || 'ارسال ناموفق بود', 'err'); }
    return true;
  }
  /* sms-send */
  const purpose = String(f.purpose.value || 'notice');
  const amount = digitsOnly(f.amount.value);
  const message = String(f.message.value || '').trim();
  if ((purpose === 'notice' || purpose === 'custom') && !message) return toast('برای «اطلاعیه» و «متن سفارشی» متن را بنویسید', 'err');
  const vars = {
    student: String(f.student.value || '').trim(),
    class: String(f.className.value || '').trim(),
    date: (typeof jdate === 'function' ? jdate(String(f.date.value || '')) : String(f.date.value || '')),
    title: String(f.title.value || '').trim(),
    subject: String(f.title.value || '').trim(),
    amount: amount ? Number(amount).toLocaleString('en-US') : '',
    message,
  };
  try {
    const r = await api('/api/admin/sms/send', { method: 'POST', body: JSON.stringify({ to, purpose, vars, message }) });
    if (r && r.ok) { toast('پیامک ارسال شد', 'ok'); render(); }
    else if (r && r.error === 'sms_disabled') toast('پنل پیامک خاموش است؛ اول پنل مالک آن را وصل کند', 'err');
    else if (r && r.error === 'notify_limit') toast('سقف پیامک امروز این شماره پر شد', 'err');
    else if (r && r.error === 'bad_purpose') toast('هدف نامعتبر است', 'err');
    else toast('ارسال ناموفق بود', 'err');
  } catch (e) { toast(e.message || 'ارسال ناموفق بود', 'err'); }
  return true;
}

/* ردیف ۲۲۴: ذخیرهٔ قواعد هشدار انضباطی (فقط مدیر — مسیر فقط در تنظیمات مدیر رندر می‌شود) */
async function handleDiscRulesForm(f) {
  const D = typeof PayeshDisciplineRules !== 'undefined' ? PayeshDisciplineRules : null;
  const raw = {
    windowDays: String((f.windowDays && f.windowDays.value) || '30').trim(),
    warnReminders: String((f.warnReminders && f.warnReminders.value) || '3').trim(),
    criticalReminders: String((f.criticalReminders && f.criticalReminders.value) || '2').trim(),
    criticalAbsences: String((f.criticalAbsences && f.criticalAbsences.value) || '2').trim(),
    warnEnabled: !!(f.warnEnabled && f.warnEnabled.checked),
    criticalEnabled: !!(f.criticalEnabled && f.criticalEnabled.checked),
  };
  const rules = D ? D.opts(raw) : raw;
  const existing = list('app_settings').find(r => r && String(r.key) === 'discipline_rules');
  const row = Object.assign(existing ? Object.assign({}, existing) : {}, rules, { key: 'discipline_rules' });
  putLocal('app_settings', row);
  saveCache(); render();
  await flushQueue();
  toast('قواعد هشدار انضباطی ذخیره شد؛ از همین لحظه اعمال می‌شود', 'ok');
  return true;
}

/* ردیف ۲۲۲: دفتر هزینهٔ دانش‌آموزی — فرم‌های هزینه/تخصیص/پرداخت */
async function handleFeeForm(kind, f, recId) {
  if (kind === 'fee-item') {
    const id = f.id && f.id.value ? Number(f.id.value) : 0;
    const title = String(f.title.value || '').trim();
    if (title.length < 2) return toast('عنوان هزینه را بنویسید (دست‌کم ۲ حرف)', 'err');
    const amount = Number(digitsOnly(f.amount.value));
    if (!Number.isInteger(amount) || amount <= 0) return toast('مبلغ باید عددی بزرگ‌تر از صفر (ریال) باشد', 'err');
    const applies = String(f.applies.value || 'school');
    const classId = f.class_id && f.class_id.value ? Number(f.class_id.value) : null;
    const studentId = f.student_id && f.student_id.value ? Number(f.student_id.value) : null;
    if (applies === 'class' && !classId) return toast('کلاس را انتخاب کنید', 'err');
    if (applies === 'student' && !studentId) return toast('دانش‌آموز را انتخاب کنید', 'err');
    const inst = Number(digitsOnly(f.installments.value) || '1');
    if (!Number.isInteger(inst) || inst < 1 || inst > 36) return toast('اقساط باید بین ۱ تا ۳۶ باشد', 'err');
    const row = {
      kind: String(f.kind.value || 'other'), title, amount, applies,
      class_id: applies === 'class' ? classId : null,
      student_id: applies === 'student' ? studentId : null,
      due_date: String(f.due_date.value || '') || null,
      installments: inst,
      mandatory: !!(f.mandatory && f.mandatory.checked),
      active: !!(f.active && f.active.checked),
      note: String((f.note && f.note.value) || '').trim().slice(0, 500),
    };
    if (id) { putLocal('fee_items', Object.assign({}, byId('fee_items', id) || {}, row, { id })); }
    else putLocal('fee_items', row);
    closeModal(); saveCache(); render(); await flushQueue();
    toast(id ? 'تغییرات ذخیره شد' : 'هزینه ثبت شد', 'ok');
    return true;
  }
  if (kind === 'fee-assign') {
    const itemId = Number(f.item_id.value || 0);
    const it = byId('fee_items', itemId);
    if (!it) return toast('هزینه را انتخاب کنید', 'err');
    const scope = String(f.scope.value || 'school');
    const classId = Number(f.class_id.value || 0) || null;
    const studentId = Number(f.student_id.value || 0) || null;
    let targets = [];
    const students = list('users').filter(u => rosterStudent(u));
    if (scope === 'class') {
      if (!classId) return toast('کلاس را انتخاب کنید', 'err');
      targets = students.filter(u => Number(u.class_id) === classId);
    } else if (scope === 'student') {
      if (!studentId) return toast('دانش‌آموز را انتخاب کنید', 'err');
      targets = students.filter(u => Number(u.id) === studentId);
    } else {
      targets = students;
    }
    if (!targets.length) return toast('هیچ دانش‌آموزی مشمول این تخصیص نیست', 'err');
    for (const u of targets) {
      putLocal('fee_assignments', {
        item_id: it.id, student_id: u.id, class_id: classId || (scope === 'class' ? classId : (u.class_id || null)),
        title: it.title || '', amount: Number(it.amount) || 0, due_date: it.due_date || null,
        installments: Number(it.installments) || 1, status: 'open', kind: it.kind || 'other',
      });
    }
    saveCache(); render(); await flushQueue();
    toast(fa(targets.length) + ' تخصیص ثبت شد', 'ok');
    return true;
  }
  if (kind === 'fee-pay') {
    const assignmentId = Number(f.assignment_id.value || 0);
    const a = byId('fee_assignments', assignmentId);
    if (!a) return toast('تخصیص را انتخاب کنید', 'err');
    const amount = Number(digitsOnly(f.amount.value));
    if (!Number.isInteger(amount) || amount <= 0) return toast('مبلغ باید عددی بزرگ‌تر از صفر (ریال) باشد', 'err');
    const date = String(f.date.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('تاریخ را درست وارد کنید', 'err');
    const receipt = String(f.receipt_no.value || '').trim();
    if (!receipt) return toast('شمارهٔ رسید لازم است', 'err');
    if (list('fee_payments').some(p => !p.deleted && String(p.receipt_no) === receipt)) return toast('این شمارهٔ رسید قبلاً ثبت شده است', 'err');
    putLocal('fee_payments', {
      assignment_id: a.id, student_id: Number(a.student_id), amount, date,
      receipt_no: receipt, method: String(f.method.value || 'cash'), note: '',
    });
    /* اگر مانده صفر شد، تخصیص خودکار «پرداخت‌شده» علامت می‌خورد */
    const paid = list('fee_payments').filter(x => !x.deleted && Number(x.assignment_id) === Number(a.id)).reduce((s2, x) => s2 + (Number(x.amount) || 0), 0);
    if (paid >= (Number(a.amount) || 0) && String(a.status) !== 'waived') {
      putLocal('fee_assignments', Object.assign({}, a, { status: 'paid' }));
    }
    saveCache(); render(); await flushQueue();
    toast('پرداخت ثبت شد — رسید ' + receipt, 'ok');
    return true;
  }
  return false;
}

/* گروه ثبت‌نام = پایه + رشته. در متوسطهٔ دوم همین کافی است؛ «کلاس/اتاق»
   فقط در برنامهٔ هفتگی تعیین می‌شود، نه در بخش کاربران. */
function ensureGroup(grade, branch) {
  const g = String(grade || '').trim();
  const b = String(branch || '').trim();
  if (!g) return null;
  const lvl = (typeof impGradeLevel === 'function') ? impGradeLevel(g) : 0;
  const mode = lvl >= 10 ? 'field' : 'class';
  const br = mode === 'field' ? b : '';
  const name = (g + (br ? ' ' + br : '')).trim();
  const found = list('classes').find(c => String(c.name || '').trim() === name);
  if (found) return found;
  if (br && typeof impEnsureLookup === 'function') impEnsureLookup('branch', br);
  return putLocal('classes', { name, grade: g, branch: br, mode, grade_level: lvl, kind: 'class', capacity: 30, school_id: 1 });
}

/* فرم‌ها هم همان واکنش زنده را دارند: دکمهٔ ثبت بی‌درنگ نشانگر می‌گیرد */
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  if (!validateRequiredForm(form)) return;
  const btn = form.querySelector('button[type="submit"], button:not([type])');
  const done = liveBegin(btn || form);
  let running;
  try { running = handleSubmit(form); }
  catch (err) {
    try { console.error(err); } catch (x) { /* noop */ }
    toast('انجام نشد: ' + friendlyError(err), 'err');
  }
  Promise.resolve(running)
    .catch((err) => {
      try { console.error(err); } catch (x) { /* noop */ }
      toast('انجام نشد: ' + friendlyError(err), 'err');
    })
    .then(done, done);
});

async function handleSubmit(form) {
  const kind = form.getAttribute('data-form');
  const f = form.elements;
  /* فرم‌های برنامهٔ هفتگی (client/schedule.js) */
  if (window.SCHED_FORMS && typeof window.SCHED_FORMS[kind] === 'function') {
    return window.SCHED_FORMS[kind](f, form);
  }
  if (kind === 'fee-item' || kind === 'fee-assign' || kind === 'fee-pay') return handleFeeForm(kind, f);
  if (kind === 'sms-test' || kind === 'sms-send') return handleSmsForm(kind, f);
  if (kind === 'disc-rules') return handleDiscRulesForm(f);

  if (kind === 'scan-code') {
    const code = String((f.code && f.code.value) || '').trim();
    if (!code) { toast('کد کارت را بزنید', 'err'); return; }
    await window.scanPairWithCode(code);
    return;
  }
  if (kind === 'setup') return doSetup(f);
  if (kind === 'pair') return doPair(f);
  if (kind === 'login') return doLogin(f);
  if (kind === 'phone-login') return doPhoneLogin(f);
  if (kind === 'claim') return doClaim(f);
  if (kind === 'unlock') return doUnlock(f);
  if (kind === 'transfer') return doTransfer(f);

  if (kind === 'class') {
    const recKind = String((f.kind && f.kind.value) || 'group');
    const idc = f.id ? Number(f.id.value) : 0;
    if (recKind === 'room') {
      const roomName = String(f.name.value || '').trim();
      if (!roomName) return toast('نام کلاس/کارگاه را بنویسید', 'err');
      const clash = list('classes').find(c => Number(c.id) !== idc && impNorm(c.name) === impNorm(roomName));
      if (clash) return toast('این نام قبلاً ثبت شده: «' + clash.name + '»', 'err');
      if (idc) putLocal('classes', Object.assign({}, byId('classes', idc) || {}, { id: idc, name: roomName, kind: 'room' }));
      else putLocal('classes', { name: roomName, kind: 'room', school_id: 1 });
      closeModal(); saveCache(); render();
      await flushQueue();
      toast(idc ? 'ذخیره شد' : (isFieldSchoolNow() ? 'محل برگزاری اضافه شد' : 'کلاس/کارگاه اضافه شد'), 'ok');
      return;
    }
    const grade = String((f.grade && f.grade.value) || '').trim();
    let branch = String((f.branch && f.branch.value) || '').trim();
    if (!grade) return toast(isFieldSchoolNow() ? 'پایه را انتخاب کنید' : 'پایه را انتخاب کنید — هر کلاس یک پایه دارد', 'err');
    /* پایه همیشه یکی از اول…دوازدهم است؛ رشته جای پایه نمی‌نشیند */
    const level = impGradeLevel(grade);
    if (!level) {
      return toast('«' + grade + '» پایه نیست — پایه یکی از اول تا دوازدهم است. رشته را در کادر رشته بنویسید.', 'err');
    }
    if (branch && userNameKey(grade) === userNameKey(branch)) {
      return toast('پایه و رشته یکی شده‌اند — رشته («' + branch + '») را در کادر پایه نوشته‌اید؛ پایه را اصلاح کنید', 'err');
    }
    const modeRaw = String((f.mode && f.mode.value) || '').trim();
    const mode = modeRaw || (level >= 10 ? 'field' : 'class');
    if (mode === 'field' && !branch) return toast('در مدرسهٔ رشته‌محور رشته را هم انتخاب کنید (مثل «دهم الکترونیک»)', 'err');
    if (mode === 'class' && branch) {
      return toast('کلاس کلاس‌محور رشته ندارد — یا نوع چیدمان را «رشته‌محور» کنید یا رشته را خالی بگذارید', 'err');
    }
    if (mode === 'class') branch = '';
    const room = String((f.room && f.room.value) || '').trim();
    /* نام کلاس: کلاس‌محور = پایه + نام ویژه؛ رشته‌محور = پایه + رشته */
    const name = String(f.name.value || '').trim() || (grade + (branch ? ' ' + branch : '')).trim();
    const id = f.id ? Number(f.id.value) : 0;
    const dup = list('classes').find(c => String(c.name).trim() === name && Number(c.id) !== id);
    if (dup) return toast((mode === 'field' ? 'این پایه و رشته قبلاً ثبت شده: «' : 'کلاسی با همین نام هست: «') + dup.name + '»', 'err');
    const row = {
      name, grade, branch, mode, grade_level: level, kind: 'class',
      capacity: Number((f.capacity && f.capacity.value) || 30),
      teacher_id: Number((f.teacher_id && f.teacher_id.value) || 0) || null,
      school_id: 1,
    };
    if (id) {
      const cur = byId('classes', id) || {};
      putLocal('classes', Object.assign({}, cur, row, { id }));
      /* کلاس درست شد ⇒ دانش‌آموزانش از «نیازمند پیگیری» بیرون می‌آیند */
      for (const u of list('users').filter(x => Number(x.class_id) === id)) {
        if (!u.followup_reason && !u.followup_ack) continue;
        const patch = Object.assign({}, u);
        patch.followup_reason = ''; /* ردیف ۲۰۵: خالی، نه حذف (سرور ادغام می‌کند) */
        patch.followup_ack = false;
        putLocal('users', patch);
      }
    } else {
      putLocal('classes', row);
    }
    /* دانش‌آموزانی که پایه و رشته‌شان با همین کلاس یکی است و هنوز کلاس
       ندارند، خودکار به آن وصل می‌شوند — همان‌هایی که از اکسل آمده‌اند و
       منتظر ساخت دستی کلاس بودند. */
    let joined = 0;
    for (const u of list('users')) {
      if (u.role !== 'student' || Number(u.class_id)) continue;
      const ug = String(u.grade || '').trim();
      const ub = String(u.field || u.branch || '').trim();
      if (impNorm(ug) !== impNorm(grade)) continue;
      if (mode === 'field' && impNorm(ub) !== impNorm(branch)) continue;
      if (mode === 'class' && impNorm(name) !== impNorm(grade + ' ' + ub) && ub) continue;
      const patch = Object.assign({}, u, { class_id: id || (list('classes').find(c => c.name === name) || {}).id });
      if (!patch.class_id) continue;
      patch.followup_reason = ''; /* ردیف ۲۰۵: خالی، نه حذف (سرور ادغام می‌کند) */
      putLocal('users', patch);
      joined += 1;
    }
    closeModal(); saveCache(); render();
    await flushQueue();
    toast((mode === 'field' ? 'پایه و رشته ' : 'کلاس ') + (id ? 'ویرایش شد' : 'ساخته شد') + (joined ? ' · ' + fa(joined) + ' دانش‌آموز به آن وصل شد' : ''), 'ok');
    return;
  }

  /* پایه و رشته */
  if (kind === 'def') {
    const defKind = String(f.kind.value || 'grade') === 'branch' ? 'branch' : 'grade';
    const name = String(f.name.value || '').trim();
    if (!name) return toast('نام را بنویسید', 'err');
    const dup = list('lookups').find(l => l.kind === defKind && String(l.name).trim() === name && (!f.id || Number(l.id) !== Number(f.id.value)));
    if (dup) return toast('این مورد قبلاً ثبت شده است', 'err');
    const row = { kind: defKind, name, order: Number((f.order && f.order.value) || 0) || (list('lookups').filter(l => l.kind === defKind).length + 1), school_id: 1 };
    const id = f.id ? Number(f.id.value) : 0;
    if (id) putLocal('lookups', Object.assign({}, byId('lookups', id) || {}, row, { id }));
    else putLocal('lookups', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast((LOOKUP_FA[defKind] || 'مورد') + (id ? ' ویرایش شد' : ' ثبت شد'), 'ok');
    return;
  }

  /* درس */
  if (kind === 'subject') {
    const name = String(f.name.value || '').trim();
    if (!name) return toast('نام درس را بنویسید', 'err');
    const row = { name, workshop: !!f.workshop.value, school_id: 1 };
    /* ردیف ۱۹۷ Q08: «پودمانی» دستی (خالی = قاعدهٔ مدرسه) */
    const mod = f.modular ? f.modular.value : '';
    const id = f.id ? Number(f.id.value) : 0;
    if (mod === '1') row.modular = true; else if (mod === '0') row.modular = false;
    if (id) {
      const prev = Object.assign({}, byId('subjects', id) || {});
      if (mod === '' && prev.modular != null) prev.modular = null;
      putLocal('subjects', Object.assign(prev, row, { id }));
    }
    else putLocal('subjects', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(id ? 'درس ویرایش شد' : 'درس ثبت شد', 'ok');
    if (!id && S.schedPendingSlot && typeof window.schedSlotModal === 'function') {
      const pending = S.schedPendingSlot; S.schedPendingSlot = null;
      /* اگر دکمهٔ «＋ تعریف درس تازه…» داخل یک بلوک (مثلاً نیمهٔ دوم) بود، همان فیلد پر شود */
      if (pending.__field) pending[pending.__field] = row.id; else pending.subject_id = row.id;
      delete pending.__field;
      window.schedSlotModal(pending);
    }
    return;
  }

  /* ── ورود دسته‌ای: مرحلهٔ ۱ (خواندن فایل) ───────────────────────── */
  if (kind === 'imp-fix') {
    const idx = Number(form.getAttribute('data-idx'));
    if (!S.imp || !isFinite(idx)) return;
    const edits = Object.assign({}, S.imp.edits || {});
    const cur = Object.assign({}, edits[idx] || {});
    Array.prototype.forEach.call(form.querySelectorAll('[name]'), inp => {
      const v = String(inp.value == null ? '' : inp.value).trim();
      if (v === '') delete cur[inp.name]; else cur[inp.name] = v;
    });
    edits[idx] = cur;
    S.imp.edits = edits;
    S.imp.checks = impCheck();          /* همه‌چیز از نو بررسی می‌شود */
    const row = (S.imp.checks || []).find(c => Number(c.idx) === idx);
    renderImportStep();
    if (row && !(row.errors || []).length && !(row.blocks || []).length) toast('اصلاح شد و به «آمادهٔ ثبت» رفت ✅', 'ok');
    else if (row) toast('ذخیره شد — هنوز ' + fa((row.errors || []).length + (row.blocks || []).length) + ' مورد مانده', 'err');
    return;
  }
  if (kind === 'import-file') {
    /* پایه‌های این فایل (پرسش مرحلهٔ ۱) */
    let pickedGrades = [];
    try {
      const boxes = form.querySelectorAll('input[name="imp-grade"]');
      pickedGrades = Array.prototype.slice.call(boxes).filter(b => b.checked).map(b => String(b.value));
      S.imp = S.imp || {};
      S.imp.grades = pickedGrades;
      /* جدا از S.imp نگه داشته می‌شود تا با رفتن به مرحلهٔ بعد گم نشود */
      S.impGrades = pickedGrades;
    } catch (e) { /* بی‌صدا */ }
    const entityNow = ['students', 'teachers', 'grades', 'attendance'].indexOf(f.kind && f.kind.value) > -1 ? f.kind.value : 'students';
    /* بدون پایه، دانش‌آموز ساخته نمی‌شود: مرحلهٔ بعد باز نمی‌شود */
    if (entityNow === 'students' && !pickedGrades.length) {
      toast('اول پایه را انتخاب کنید — بدون پایه، دانش‌آموز ثبت نمی‌شود', 'err');
      const hint = form.querySelector('[data-imp-grade-hint]');
      if (hint) hint.style.display = 'block';
      return;
    }
    const file = f.file && f.file.files && f.file.files[0];
    if (!file) return toast('فایلی انتخاب نشده', 'err');
    const X = window.PayeshXlsx;
    if (!X) return toast('خوانندهٔ فایل بارگذاری نشده — نسخهٔ تازهٔ برنامه را نصب کنید', 'err');
    try {
      const entity = ['students', 'teachers', 'grades', 'attendance'].indexOf(f.kind && f.kind.value) > -1 ? f.kind.value : 'students';
      const isXlsx = /\.xlsx$/i.test(file.name);
      const book = isXlsx ? await X.read(await file.arrayBuffer()) : X.fromCsv(await file.text());
      const sheet = (book.sheets || []).find(sh => (sh.rows || []).length) || book.sheets[0];
      if (!sheet || !(sheet.rows || []).length) return toast('این فایل هیچ سطری ندارد', 'err');
      const allRows = (sheet.rows || []).filter(r => (r || []).some(c => String(c == null ? '' : c).trim() !== ''));
      if (!allRows.length) return toast('در این فایل سطر داده‌ای نیست', 'err');
      const width = allRows.reduce((m, r) => Math.max(m, (r || []).length), 0);
      /* ردیف تیتر: پرمحتواترین ردیف میان پنج ردیف نخست (همان قاعدهٔ p2) */
      let hi = 0, bestCells = 0;
      allRows.slice(0, 5).forEach((r, i) => {
        const n = (r || []).filter(c => String(c == null ? '' : c).trim()).length;
        if (n > bestCells) { bestCells = n; hi = i; }
      });
      const first = allRows[hi] || [];
      const guess = impAutoMap(first, entity);
      const hasHeader = Object.keys(guess).some(k => guess[k]);
      const rows = hasHeader ? allRows.slice(hi + 1) : allRows;
      if (!rows.length) return toast('در این فایل سطر داده‌ای نیست', 'err');
      const headers = hasHeader
        ? [...Array(width)].map((_, i) => String(first[i] == null ? '' : first[i]).trim() || ('ستون ' + fa(i + 1)))
        : [...Array(width)].map((_, i) => 'ستون ' + fa(i + 1));
      S.imp = {
        step: 2, kind: entity,
        headerRow: hasHeader ? hi + 1 : 0,
        fileName: file.name, sheetName: sheet.name,
        headers, rows,
        map: [...Array(width)].map((_, i) => guess[i] || ''),
      };
      renderImportStep();
    } catch (err) {
      const msg = String(err && err.message || err);
      toast('فایل خوانده نشد: ' + msg, 'err');
    }
    return;
  }

  /* اطلاعیه: اول روی همین دستگاه، بعد در صف — وقتی مدرسه خاموش است هم ثبت می‌شود */
  /* ردیف ۱۹۷ Q10: روز تعطیل/غیرحضوری — ردیف calendar + اطلاعیهٔ مهم + جابه‌جایی امتحان داخلی */
  /* ردیف ۱۹۷ (Q12 / F21): «افزودن امتحان» — همان قواعد SchoolExams.add در Dart */
  if (kind === 'exam') {
    const date = String((f.date && f.date.value) || '').slice(0, 10);
    const ek = f.kind && f.kind.value === 'national' ? 'national' : 'internal';
    const subjectId = Number(f.subject_id && f.subject_id.value) || null;
    const classId = Number(f.class_id && f.class_id.value) || null;
    const title = String((f.title && f.title.value) || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('روز امتحان را انتخاب کنید', 'err');
    if (date < todayISO()) return toast('روز امتحان گذشته است', 'err');
    if (!subjectId && !title) return toast('درس یا عنوان امتحان را بنویسید', 'err');
    if (title.length > 200) return toast('عنوان طولانی است', 'err');
    /* ردیف ۱۹۵ موج ۳: نهایی کشوری فقط پایهٔ نهم، یازدهم و دوازدهم (server/exam-rules.js national_grade) */
    if (ek === 'national' && classId) {
      const cg = String((byId('classes', classId) || {}).grade || '').trim()
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/^پایه(ٔ|ی)?\s*/, '');
      const ord = { اول: 1, دوم: 2, سوم: 3, چهارم: 4, پنجم: 5, ششم: 6, هفتم: 7, هشتم: 8, نهم: 9, دهم: 10, یازدهم: 11, دوازدهم: 12 };
      const gn = /^\d{1,2}$/.test(cg) ? Number(cg) : (ord[cg] || null);
      if (gn != null && ![9, 11, 12].includes(gn)) return toast('امتحان نهایی کشوری فقط برای پایه‌های نهم، یازدهم و دوازدهم است', 'err');
    }
    const row = { date, kind: ek, title, created_by: S.user ? S.user.id : null, school_id: 1 };
    if (subjectId) row.subject_id = subjectId;
    if (classId) row.class_id = classId;
    putLocal('exams', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast('امتحان ثبت شد', 'ok');
    if (S.online) syncNow(true);
    return;
  }
  if (kind === 'dayoff') {
    const date = String((f.date && f.date.value) || '').slice(0, 10);
    const dk = f.kind ? f.kind.value : 'closed';
    const reason = String((f.reason && f.reason.value) || '').trim();
    const examsTo = String((f.exams_to && f.exams_to.value) || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('روز را انتخاب کنید', 'err');
    if (!reason) return toast('علت را بنویسید', 'err');
    if (examsTo && examsTo <= date) return toast('روز تازهٔ امتحان باید بعد از روز تعطیل باشد', 'err');
    if (dayOffOf(date)) return toast('برای این روز قبلاً اعلام شده است', 'err');
    putLocal('calendar', { date, kind: dk, reason, exams_to: examsTo || null, created_by: S.user ? S.user.id : null, school_id: 1 });
    let moved = 0, national = 0;
    for (const ex of list('exams').filter(x => String(x.date) === date)) {
      if (['national'].includes(ex.kind)) { national++; continue; }
      if (!examsTo) continue;
      putLocal('exams', Object.assign({}, ex, { date: examsTo, moved_from: date }));
      moved++;
    }
    const label = DAY_OFF_FA[dk];
    if (f.notify && f.notify.checked) {
      putLocal('announcements', {
        title: label + ' — ' + jdate(date),
        body: reason + (dk === 'closed' ? '\nمدرسه در این روز تعطیل است.' : '\nکلاس‌ها در این روز به‌صورت غیرحضوری (مجازی) برگزار می‌شود.')
          + (moved ? '\nامتحان‌های این روز به ' + jdate(examsTo) + ' منتقل شد.' : ''),
        severity: 'important', date: todayISO(), kind: 'day_off', day: date,
        author_id: S.user ? S.user.id : null, school_id: 1,
      });
    }
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(label + ' ثبت شد' + (moved ? ' · ' + fa(moved) + ' امتحان منتقل شد' : '')
      + (national ? ' · ' + fa(national) + ' امتحان نهایی جابه‌جا نمی‌شود (با اداره هماهنگ کنید)' : ''), national ? 'err' : 'ok');
    if (S.online) syncNow(true);
    return;
  }

  if (kind === 'ann') {
    const title = String(f.title.value || '').trim();
    if (!title) return toast('عنوان اطلاعیه را بنویسید', 'err');
    const id = f.id ? Number(f.id.value) : 0;
    const row = {
      title, body: String(f.body.value || '').trim(), severity: f.severity ? f.severity.value : 'normal',
      date: (id && (byId('announcements', id) || {}).date) || todayISO(),
      author_id: S.user ? S.user.id : null, school_id: 1,
    };
    /* ردیف ۱۹۷ (F19): اطلاعیهٔ دبیر فقط برای یکی از کلاس‌های خودش */
    if (S.role === 'teacher') {
      const cid = Number(f.class_id && f.class_id.value);
      if (!cid || !myTeachClassIds().has(cid)) return toast('کلاس را انتخاب کنید', 'err');
      row.class_id = cid;
    }
    if (id) putLocal('announcements', Object.assign({}, byId('announcements', id) || {}, row, { id }));
    else putLocal('announcements', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(id ? 'اطلاعیه ویرایش شد' : 'اطلاعیه منتشر شد', 'ok');
    if (S.online) syncNow(true);
    return;
  }

  /* درخواست مرخصی (ولی/دانش‌آموز/کادر) */
  /* ردیف ۱۹۷ (Q12 / F19): تکلیف و یادداشت انضباطی */
  if (kind === 'hw') {
    const cid = Number(f.class_id && f.class_id.value);
    const title = String((f.title && f.title.value) || '').trim();
    if (!cid) return toast('کلاس را انتخاب کنید', 'err');
    if (!title) return toast('عنوان تکلیف را بنویسید', 'err');
    const due = String((f.due && f.due.value) || '').trim();
    const row = { class_id: cid, title, body: String((f.body && f.body.value) || '').trim(), date: todayISO(),
      author_id: S.user ? S.user.id : null, school_id: 1 };
    if (due) row.due = due;
    if (f.subject_id && f.subject_id.value) row.subject_id = Number(f.subject_id.value);
    putLocal('homework', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast('تکلیف ثبت شد', 'ok');
    return;
  }
  if (kind === 'disc') {
    const sid = Number(f.student_id && f.student_id.value);
    const st = byId('users', sid) || {};
    const note = String((f.note && f.note.value) || '').trim();
    if (!note) return toast('متن یادداشت را بنویسید', 'err');
    putLocal('discipline', { student_id: sid, class_id: st.class_id != null ? Number(st.class_id) : null,
      kind: String((f.kind && f.kind.value) || 'note'), note, date: todayISO(), author_id: S.user ? S.user.id : null, school_id: 1 });
    closeModal(); saveCache(); render();
    await flushQueue();
    toast('یادداشت انضباطی ثبت شد', 'ok');
    return;
  }

  /* ردیف ۱۹۷ (Q12 / F27، F29): ولی می‌فرستد؛ مشاور وقت ملاقات می‌گذارد. سرور parent_id و
     replied_by را مهر می‌کند (server/policy.js) — این‌جا هم همان را می‌گذاریم تا نسخهٔ محلی درست باشد. */
  if (kind === 'pmsg') {
    const val = (n) => { const e = f.namedItem ? f.namedItem(n) : f[n]; return e && e.value != null ? String(e.value).trim() : ''; };
    const me = S.user ? Number(S.user.id) : null;
    let row;
    if (S.role === 'counselor') {
      row = { student_id: Number(val('student_id')) || null, parent_id: null, to: 'counselor', teacher_id: null, kind: 'appointment',
        text: val('text'), status: 'scheduled', appt_date: val('appt_date'), replied_by: me };
      if (val('appt_time')) row.appt_time = val('appt_time');
    } else {
      const to = val('to');
      row = { student_id: Number(val('student_id')) || null, parent_id: me, to, teacher_id: to === 'teacher' ? (Number(val('teacher_id')) || null) : null,
        kind: val('kind') || 'message', text: val('text'), status: 'open' };
      if (val('want_date')) row.want_date = val('want_date');
    }
    const issue = pmsgIssue(row);
    if (issue) return toast(PMSG_ISSUE_FA[issue] || 'درخواست کامل نیست', 'err');
    putLocal('parent_msgs', Object.assign(row, { created_at: new Date().toISOString(), school_id: 1 }));
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(S.role === 'counselor' ? 'وقت ملاقات برای اولیا ثبت شد' : ({ appointment: 'درخواست وقت ملاقات فرستاده شد' })[row.kind] || 'پیام فرستاده شد', 'ok');
    return;
  }
  if (kind === 'pmsg-reply') {
    const val = (n) => { const e = f.namedItem ? f.namedItem(n) : f[n]; return e && e.value != null ? String(e.value).trim() : ''; };
    const m = byId('parent_msgs', Number(val('id')));
    if (!m || !pmsgRecipient(m)) return toast('این پیام در محدودهٔ شما نیست', 'err');
    const status = val('status') || 'answered';
    const row = Object.assign({}, m, { status, replied_by: S.user ? Number(S.user.id) : null, answered_at: new Date().toISOString() });
    if (val('reply')) row.reply = val('reply');
    if (status === 'scheduled') { row.appt_date = val('appt_date'); row.appt_time = val('appt_time') || null; }
    const issue = pmsgIssue(row);
    if (issue) return toast(PMSG_ISSUE_FA[issue] || 'درخواست کامل نیست', 'err');
    putLocal('parent_msgs', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(status === 'scheduled' ? 'وقت ملاقات ثبت شد' : status === 'closed' ? 'پیام بسته شد' : 'پاسخ ثبت شد', 'ok');
    return;
  }
  if (kind === 'cnote') {
    const val = (n) => { const e = f.namedItem ? f.namedItem(n) : f[n]; return e && e.value != null ? String(e.value).trim() : ''; };
    const row = { student_id: Number(val('student_id')) || null, kind: val('kind') || 'session', text: val('text'),
      date: val('date') || todayISO(), author_id: S.user ? Number(S.user.id) : null, school_id: 1 };
    if (row.kind !== 'session') row.track = val('track');
    /* ردیف ۱۹۷ (Q13 / F39): امتیاز بخش‌های هدایت تحصیلی (اختیاری) */
    const sc = {};
    for (const g of Object.keys(GUIDANCE_WEIGHTS)) { const v = norm(val('g_' + g)); if (v) sc[g] = v; }
    if (Object.keys(sc).length) row.scores = sc;
    const issue = cnoteIssue(row);
    if (issue) return toast(PMSG_ISSUE_FA[issue] || 'درخواست کامل نیست', 'err');
    putLocal('counselor_notes', row);
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(({ guidance: 'هدایت تحصیلی ثبت شد' })[row.kind] || 'جلسهٔ مشاوره ثبت شد', 'ok');
    return;
  }

  if (kind === 'cref') {
    const studentId = Number(f.student_id && f.student_id.value);
    const reason = String((f.reason && f.reason.value) || '').trim();
    if (!studentId) return toast('دانش‌آموز را انتخاب کنید', 'err');
    if (!reason) return toast('علت ارجاع را بنویسید', 'err');
    putLocal('counselor_refs', {
      student_id: studentId, reason, status: 'open',
      referred_by: S.user ? S.user.id : null, referred_at: new Date().toISOString(), school_id: 1,
    });
    closeModal(); saveCache(); render();
    await flushQueue();
    toast('به صف مشاور ارجاع شد', 'ok');
    return;
  }

  if (kind === 'leave') {
    /* ردیف ۱۹۷ (Q02): روزانه/بازه یا ساعتی، نوع، پیوست؛ مدیر می‌تواند همزمان تأیید کند */
    const val = (n) => { const e = f.namedItem ? f.namedItem(n) : f[n]; return e && e.value != null ? String(e.value).trim() : ''; };
    const studentId = Number(val('student_id') || (S.user && S.user.id));
    if (!studentId) return toast('دانش‌آموز را انتخاب کنید', 'err');
    const leaveMode = val('kind') === 'hours' ? 'hours' : 'day';
    const date = val('date') || todayISO();
    const dateTo = val('date_to');
    const row = { student_id: studentId, date, reason: val('reason') };
    if (leaveMode === 'hours') Object.assign(row, { kind: 'hours', time_from: val('time_from'), time_to: val('time_to') });
    else if (dateTo && dateTo !== date) row.date_to = dateTo;
    if (val('type')) row.type = val('type');
    const fileEl = form.querySelector('input[type="file"][name="attachment"]');
    const file = fileEl && fileEl.files && fileEl.files[0];
    if (file) {
      const uri = await leaveShrinkImage(file);
      if (!uri) return toast(LEAVE_ISSUE_FA.bad_attachment, 'err');
      row.attachment = uri;
    }
    const issue = leaveIssue(row);
    if (issue) return toast(LEAVE_ISSUE_FA[issue] || 'درخواست کامل نیست', 'err');
    const approveEl = form.querySelector('input[name="approve"]');
    const approveNow = S.role === 'manager' && approveEl && approveEl.checked;
    putLocal('leaves', Object.assign(row, {
      status: approveNow ? 'approved' : 'pending',
      by_id: S.user ? S.user.id : null, school_id: 1, created_at: new Date().toISOString(),
    }, approveNow ? { decided_by: S.user.id, decided_at: new Date().toISOString() } : {}));
    closeModal(); saveCache(); render();
    await flushQueue();
    toast(approveNow ? 'مرخصی ثبت و تأیید شد' : 'درخواست ثبت شد — اگر مدرسه خاموش باشد، خودکار می‌رسد', 'ok');
    if (S.online) syncNow(true);
    return;
  }

  /* کاربر تازه + کارت پیوند */
  if (kind === 'user') {
    const name = String(f.name.value || '').trim();
    if (!name) return toast('نام را بنویسید', 'err');
    const nid = digitsOnly(f.national_id ? f.national_id.value : '');
    const phone = mobile11(f.phone ? f.phone.value : '');
    if (nid && !impValidNid(nid)) return toast('کد ملی باید دقیقاً ۱۰ رقم باشد', 'err');
    if (String(digitsOnly(f.phone ? f.phone.value : '')).trim() && !/^09\d{9}$/.test(phone)) {
      return toast('شمارهٔ همراه «' + String(f.phone.value).trim() + '» درست نیست — باید ۱۱ رقم و با ۰۹ شروع شود', 'err');
    }
    const dupRow = {
      name, national_id: nid, phone,
      birth_date: impAnyDate((f.birth_date && f.birth_date.value) || ''),
      father_name: String((f.father_name && f.father_name.value) || '').trim(),
    };
    const dup = findUserDuplicates(dupRow, 0);
    if (dup.nid.length) return toast('این کد ملی برای «' + dup.nid[0].name + '» ثبت شده است — همان شخص است؛ به‌جای ساختن کاربر تازه، همان را ویرایش کنید', 'err');
    if (dup.phone.length) return toast('این شمارهٔ همراه برای «' + dup.phone[0].name + '» ثبت شده است — همان شخص است؛ همان را ویرایش کنید', 'err');
    const dupKey = userNameKey(name) + '|' + phone + '|' + dupRow.birth_date;
    if (dup.person.length && S.userDupOk !== dupKey) {
      S.userDupOk = dupKey;
      userDupBanner(form, dup.person);
      return;
    }
    S.userDupOk = null;
    const warnBox = document.getElementById('user-dup-warn');
    if (warnBox) warnBox.remove();

    const role = f.role.value || 'student';
    const row = {
      name, role,
      class_id: f.class_id && f.class_id.value ? Number(f.class_id.value) : null,
      national_id: nid,
      phone,
      birth_date: impAnyDate((f.birth_date && f.birth_date.value) || ''),
      gender: String((f.gender && f.gender.value) || '').trim(),
      active: 1, school_id: 1,
    };
    if (!row.birth_date) delete row.birth_date;
    if (!row.gender) delete row.gender;
    USER_EXTRA_FORM.forEach(([k]) => {
      if (!f[k]) return;
      const raw = String(f[k].value || '').trim();
      if (!raw) return;
      /* شماره‌های همراهِ خانواده هم با صفرِ اول ذخیره می‌شوند */
      row[k] = /_phone$/.test(k) ? (mobile11(raw) || raw) : raw;
    });
    const created = putLocal('users', row);
    /* ولی: حساب ولی ساخته و به دانش‌آموز وصل می‌شود */
    const pName = String((f.parent_name && f.parent_name.value) || '').trim();
    const pPhone = mobile11((f.parent_phone && f.parent_phone.value) || '');
    if (role === 'student' && (pName || pPhone)) {
      const existing = pPhone ? list('users').find(u => u.role === 'parent' && digitsOnly(u.phone || '') === pPhone) : null;
      const parent = existing || putLocal('users', { name: pName || ('ولی ' + name), role: 'parent', phone: pPhone, active: 1, school_id: 1 });
      putLocal('parent_links', { parent_id: parent.id, student_id: created.id, relation: 'father' });
    }
    S.creds = undefined;      /* فهرست رمزها تازه شود */
    /* اگر از فهرست «نیازمند پیگیری» آمده بودیم، آن ردیف حل‌شده می‌شود */
    if (S.fixIssueId) {
      const issue = byId('import_issues', Number(S.fixIssueId));
      if (issue) putLocal('import_issues', Object.assign({}, issue, { status: 'done', closed_at: new Date().toISOString() }));
      S.fixIssueId = null;
    }
    closeModal(); saveCache(); render();
    await flushQueue();
    await pullAll().catch(() => {});

    /* کارت ورود: نام کاربری و رمز، تا مدیر همان‌جا به کاربر بگوید */
    /* نام کاربری = شمارهٔ همراه، و اگر شماره نبود = کد ملی (همان قاعدهٔ سرور) */
    const shownUser = phone || nid || 'ثبت نشده';
    const shownPass = String((f.password && f.password.value) || '') || nid || 'کد ملی';
    let pairCode = '';
    if (!PHONE_MODE && created.id > 0 && S.online) {
      try {
        const r = await api('/api/admin/pair-code', { method: 'POST', body: { user_id: created.id } });
        pairCode = r.code || '';
      } catch (err) { /* کارت پیوند اختیاری است */ }
    }
    S.modalTitle = 'کاربر ساخته شد — ' + name;
    modal(`<div class="card tight" style="margin:0 0 10px">
        <div class="row between"><span class="muted">نام کاربری ${phone ? '(شمارهٔ همراه)' : nid ? '(کد ملی)' : '(شمارهٔ همراه)'}</span><b class="ltr">${esc(shownUser)}</b></div>
        <div class="row between" style="margin-top:6px"><span class="muted">رمز عبور</span><b class="ltr">${esc(shownPass)}</b></div>
        <div class="row between" style="margin-top:6px"><span class="muted">نقش</span><b>${esc(ROLE_FA[role] || role)}</b></div>
      </div>
      ${pairCode ? `<div class="small">یا این کارت پیوند را بدهید تا بدون رمز وارد شود (۷ روز، یک‌بار مصرف):</div>
        <div class="ltr" style="font-size:1.6rem;font-weight:800;letter-spacing:2px;text-align:center;margin:10px 0">${esc(pairCode)}</div>` : ''}
      <div class="small muted">این دو مقدار را به خودِ کاربر بدهید؛ هر وقت خواست می‌تواند از «تغییر رمز» عوضش کند.</div>
      <button class="btn primary block" data-act="modal-close" style="margin-top:10px">باشه</button>`);
    toast('کاربر ساخته شد', 'ok');
    return;
  }

  /* منبع آپدیت */
  /* تغییر رمز عبور خودِ کاربر */
  if (kind === 'own-password') {
    const fv = (n) => { const el = f[n]; return el ? String(el.value || '') : ''; };
    const current = fv('current') || S.loginPw || S.user.__pw || '';
    const next = fv('next');
    const again = fv('again');
    if (next.length < 4) return toast('رمز تازه باید حداقل ۴ نویسه باشد', 'err');
    if (next !== again) return toast('رمز تازه و تکرارش یکی نیست', 'err');
    const nidNow = String((S.user && S.user.national_id) || '').trim();
    if (nidNow.length >= 4 && next.trim() === nidNow) return toast('رمز تازه نباید کد ملی باشد — رمز دیگری انتخاب کنید', 'err');
    try {
      if (PHONE_MODE) {
        /* روی گوشی: نسخهٔ قابل‌بررسی را خودمان می‌سازیم و در صندوقچه می‌گذاریم */
        const verifier = makeVerifier(next);
        await window.PayeshPhone.send({
          uid: 'pw-' + uid(), user_id: S.user.id, role: S.role,
          op: { collection: 'users', type: 'put', id: S.user.id, data: { __password_verifier: verifier }, base_version: 0 },
        });
        localStorage.setItem('payesh.own.pw', verifier);
        toast('رمز تازه ثبت شد — با اولین اتصال به سیستم مدرسه اعمال می‌شود', 'ok');
      } else {
        await api('/api/auth/password', { method: 'POST', body: { current, next } });
        toast('رمز عبور عوض شد', 'ok');
      }
      S.mustChange = false; S.loginPw = '';
      closeModal(); render();
    } catch (e) {
      const em = String((e && e.message) || '');
      if (/password_is_default/.test(em)) return toast('رمز تازه نباید کد ملی باشد — رمز دیگری انتخاب کنید', 'err');
      if (/password_unchanged/.test(em)) return toast('رمز تازه با رمز فعلی یکی است — رمز دیگری انتخاب کنید', 'err');
      if (/bad_credentials/.test(em)) return toast('رمز فعلی درست نیست', 'err');
      toast('تغییر رمز ناموفق: ' + em, 'err');
    }
    return;
  }

  /* ویرایش کاربر توسط مدیر */
  if (kind === 'user-full') {
    const uid = Number(f.id.value);
    const u = byId('users', uid);
    if (!u) return toast('کاربر پیدا نشد — صفحه را تازه کنید', 'err');
    const patch = Object.assign({}, u);
    const take = k => {
      if (!f[k]) return;
      const v = String(f[k].value || '').trim();
      if (v) patch[k] = v; else if (patch[k]) patch[k] = '';
    };
    ['first_name', 'last_name', 'national_id', 'phone', 'birth_date', 'gender', 'grade'].forEach(take);
    (typeof IMP_EXTRA_FIELDS !== 'undefined' ? IMP_EXTRA_FIELDS : []).forEach(take);
    /* ردیف ۲۰۳: name = نام + نام خانوادگی (هرگز نام خانوادگی دو بار) */
    if (f.first_name) {
      patch.name = [patch.first_name, patch.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (!patch.name) return toast('نام را بنویسید', 'err');
    }
    ['phone', 'father_phone', 'mother_phone', 'guardian_phone'].forEach(k => {
      if (patch[k]) patch[k] = mobile11(patch[k]);
    });
    if (patch.national_id) patch.national_id = digitsOnly(patch.national_id);
    if (patch.phone) {
      const clash = list('users').find(x => Number(x.id) !== uid && digitsOnly(x.phone || '') === patch.phone);
      if (clash) return toast('این شماره برای «' + clash.name + '» ثبت شده است', 'err');
    }
    putLocal('users', patch);
    /* هر تغییری در مشخصات پدر/مادر، روی حساب خودِ ولی هم می‌نشیند */
    if (u.role === 'student') {
      const relMap = [['پدر', 'father_name', 'father_phone'], ['مادر', 'mother_name', 'mother_phone']];
      for (const l of list('parent_links').filter(x => Number(x.student_id) === uid)) {
        const hit = relMap.find(r => String(l.relation || '') === r[0]);
        if (!hit) continue;
        const pu = byId('users', Number(l.parent_id));
        if (!pu) continue;
        const pp = Object.assign({}, pu);
        if (patch[hit[1]]) pp.name = patch[hit[1]];
        if (patch[hit[2]]) pp.phone = digitsOnly(patch[hit[2]]);
        putLocal('users', pp);
      }
    }
    closeModal(); saveCache(); render();
    await flushQueue();
    toast('مشخصات ذخیره شد' + (u.role === 'student' ? ' — حساب ولی هم به‌روز شد' : ''), 'ok');
    return;
  }

  if (kind === 'user-creds') {
    const uidNum = Number(f.id.value);
    const u = byId('users', uidNum);
    if (!u) return toast('این کاربر پیدا نشد — صفحه را تازه کنید', 'err');
    const phone = digitsOnly(f.phone.value);
    const pass = String(f.password.value || '').trim();
    if (phone && phone.length < 10) return toast('شمارهٔ همراه کامل نیست (۱۱ رقم)', 'err');
    if (pass && pass.length < 4) return toast('رمز عبور حداقل ۴ نویسه باشد', 'err');
    if (phone) {
      const clash = list('users').find(x => Number(x.id) !== uidNum && digitsOnly(x.phone || '') === phone);
      if (clash) return toast('این شماره برای «' + fullName(clash) + '» ثبت شده است', 'err');
    }
    const patch = { phone };
    if (pass) patch.password = pass;
    if (!PHONE_MODE) {
      try {
        const r = await api('/api/admin/users/' + uidNum, { method: 'PATCH', body: patch });
        if (!r.ok) throw new Error(r.error === 'duplicate_phone' ? 'این شماره برای «' + (r.name || 'کاربر دیگر') + '» ثبت شده' : (r.error || 'خطا'));
      } catch (e) {
        const code = String((e && (e.message || e)) || '');
        if (!(e && e.status === 404) && !/not_found/.test(code)) return toast('ذخیره نشد: ' + friendlyError(e), 'err');
      }
    }
    putLocal('users', Object.assign({}, u, { phone }, pass ? { password_hash: 'set' } : {}));
    if (PHONE_MODE && pass) {
      try {
        await window.PayeshPhone.send({
          uid: 'pw-' + uid(), user_id: S.user.id, role: S.role,
          op: { collection: 'users', type: 'put', id: uidNum, data: { __password_verifier: makeVerifier(pass) }, base_version: 0 },
        });
      } catch (e) { /* آفلاین — در صف می‌ماند */ }
    }
    S.creds = undefined;
    closeModal();
    saveCache(); render();
    await flushQueue();
    if (!PHONE_MODE) await pullAll().catch(() => {});
    toast('کاربری ذخیره شد' + (pass ? ' — رمز تازه: ' + pass : ''), 'ok');
    render();
    return;
  }

  if (kind === 'user-edit') {
    let id = Number(f.id.value);
    const u = byId('users', id);
    if (!u) return toast('این کاربر پیدا نشد — صفحه را تازه کنید', 'err');
    const phone = digitsOnly(f.phone.value);
    if (phone && phone.length < 10) return toast('شمارهٔ همراه کامل نیست', 'err');
    if (phone) {
      const clash = list('users').find(x => Number(x.id) !== Number(id) && digitsOnly(x.phone || '') === phone);
      if (clash) return toast('این شمارهٔ همراه برای «' + clash.name + '» ثبت شده است — دو کاربر نمی‌توانند یک نام کاربری داشته باشند', 'err');
    }
    const password = String(f.password.value || '');
    const patch = { name: String(f.name.value || '').trim() || u.name, phone, active: f.active.checked };
    if (f.birth_date) patch.birth_date = impAnyDate(f.birth_date.value || '');
    if (f.gender) patch.gender = String(f.gender.value || '').trim();
    /* فیلدهای تکمیلیِ فرم (پدر و مادر، نشانی، معدل، حمایتی، …) */
    USER_EXTRA_FORM.forEach(([k]) => {
      if (!f[k]) return;
      const v = String(f[k].value || '').trim();
      if (v) patch[k] = v; else if (u[k]) patch[k] = '';
    });
    /* ردیف ۱۹۷: بخش مخصوص نقش (سمت و تیک‌ها، پایه/رشته/کلاس، نسبت، درس‌های دبیر) */
    /* f همان form.elements است (نه خود فرم) */
    const roleSel = f.namedItem('role');
    if (roleSel && roleSel.value && roleSel.value !== u.role) patch.role = roleSel.value;
    if (form.querySelector('[data-edit-access]')) {
      const r = patch.role || u.role;
      const ticked = EDIT_STAFF_ACCESS.map(([k]) => k).filter(k => f['access_' + k] && f['access_' + k].checked);
      /* ردیف ۱۹۷ (Q06): هیچ تیکی = «هیچ» آگاهانه (['none'])؛ [] یعنی پیش‌فرض سمت */
      patch.access = EDIT_GRANTABLE.includes(r) ? (ticked.length ? ticked : ['none']) : [];
    }
    ['position', 'relation', 'job', 'grade', 'field'].forEach(k => {
      if (!f[k]) return;
      const v = String(f[k].value || '').trim();
      if (v) patch[k] = v; else if (u[k]) patch[k] = '';
    });
    if (f.class_id) patch.class_id = f.class_id.value ? Number(f.class_id.value) : null;
    /* ردیف ۲۰۴: مدرسهٔ رشته‌محور جعبهٔ کلاس ندارد — با تغییر پایه یا رشته پیوند گروه قدیمی برداشته می‌شود
       تا پایه و رشتهٔ تازه همه‌جا شمرده شود (همان کار فرم برنامه) */
    else if (u.class_id && ('grade' in patch || 'field' in patch)) patch.class_id = null;
    if (form.querySelector('[data-edit-teaches]')) {
      patch.teaches = Array.from(form.querySelectorAll('[data-edit-teaches] input[type=checkbox]'))
        .filter(x => x.checked)
        .map(x => {
          const t = { subject_id: Number(x.name.slice(6)), subject: x.dataset.subject };
          if (x.dataset.grade) t.grade = x.dataset.grade;
          if (x.dataset.branch) t.branch = x.dataset.branch;
          return t;
        });
      patch.subject = [...new Set(patch.teaches.map(t => t.subject))].join('، ');
    }
    let savedOnServer = false, passwordOnServer = false;
    if (!PHONE_MODE) {
      /* اگر کارمند تازه و آفلاین ساخته شده، شناسه‌اش محلی است؛ اول با
         همگام‌سازی شناسهٔ واقعی را می‌گیریم تا ویرایش روی سرور بنشیند. */
      if (id < 0) {
        await flushQueue();
        await pullAll().catch(() => {});
        const found = list('users').find(x => x.id > 0 && (
          (phone && x.phone === phone) || x.name === (patch.name || u.name)));
        if (found) id = found.id;
      }
      try {
        const r = await api('/api/admin/users/' + id, { method: 'PATCH', body: Object.assign({}, patch, password ? { password } : {}) });
        if (!r.ok) throw new Error(r.error === 'duplicate_phone' ? 'این شماره برای «' + (r.name || 'کاربر دیگر') + '» ثبت شده'
          : r.error === 'role_change_denied' ? 'نقش اصلی (دانش‌آموز، دبیر، ولی) عوض نمی‌شود — برای نقش دیگر کاربر تازه بسازید'
          : r.error === 'last_manager' ? 'این تنها مدیر مدرسه است — اول مدیر دیگری تعریف کنید'
          : (r.error || 'خطا'));
        savedOnServer = true;
        passwordOnServer = !!password;
      } catch (e) {
        /* کاربر هنوز در سرور ساخته نشده (یا سرور نسخهٔ قدیمی است): تغییر را
           نگه می‌داریم و از مسیر همگام‌سازی می‌فرستیم — هیچ‌وقت «not_found». */
        const code = String((e && (e.message || e)) || '');
        if (!(e && e.status === 404) && !/not_found/.test(code)) {
          return toast('ذخیره نشد: ' + friendlyError(e), 'err');
        }
      }
    }
    /* اگر شناسهٔ واقعی پیدا شد، همان را نگه می‌داریم تا رکورد تکراری نشود */
    putLocal('users', Object.assign({}, u, { id }, patch, password ? { password_hash: 'set' } : {}));
    if (PHONE_MODE && password) {
      await window.PayeshPhone.send({
        uid: 'pw-' + uid(), user_id: S.user.id, role: S.role,
        op: { collection: 'users', type: 'put', id, data: { __password_verifier: makeVerifier(password) }, base_version: 0 },
      });
    }
    S.creds = undefined;      /* رمز نمایش‌داده‌شده باید تازه شود */
    closeModal(); saveCache(); render();
    await flushQueue();
    if (!PHONE_MODE) await pullAll().catch(() => {});
    S.creds = undefined;
    render();
    if (password && !passwordOnServer) {
      toast(PHONE_MODE
        ? 'اطلاعات ذخیره شد — رمز تازه با اولین اتصال به سیستم مدرسه اعمال می‌شود'
        : 'اطلاعات ذخیره شد؛ رمز پس از همگام‌سازی با سیستم مدرسه اعمال می‌شود', 'ok');
    } else {
      toast(savedOnServer || PHONE_MODE ? 'کاربر ویرایش شد' : 'تغییرات ذخیره شد و با همگام‌سازی اعمال می‌شود', 'ok');
    }
    return;
  }

  if (kind === 'update') {
    try {
      const r = await api('/api/admin/update/settings', { method: 'POST', body: { base: String(f.base.value || '').trim() } });
      S.remote = Object.assign({}, S.remote || {}, { base: r.base });
      toast('منبع آپدیت ذخیره شد', 'ok');
      render();
    } catch (err) { toast('ذخیره نشد: ' + err.message, 'err'); }
    return;
  }
}
