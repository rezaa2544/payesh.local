/* ═══════════════════════════════════════════════════════════════════
   پایش-لوکال — فرم‌کیت (FormKit)
   ابزارهای مشترک مهندسی فرانت‌اند — ردیف/گردش FE-01

   چهار قطعه، همهٔ آن‌ها بدون وابستگی و هم‌سطح:

   ۱) debounce        — تأخیر تا پایان سکوت (نمونهٔ ویدیو: ۳۰۰ms)
   ۲) stableCache     — کش دادهٔ پایدار با نسخه‌بندی و ابطال صریح،
                        گره‌خورده به «دامنه» (مدرسه/کاربر) تا دادهٔ
                        مدرسهٔ A هرگز روی مدرسهٔ B دیده نشود
   ۳) submitLock      — قفل هم‌زمانِ دکمهٔ ارسال (هم‌زمان UI و منطق)؛
                        خطا هرگز دکمه را برای همیشه قفل نمی‌گذارد
   ۴) typed           — اعتبارسنجی تایپ‌شدهٔ بدنهٔ درخواست
                        (همتای server/validate.js؛ هم‌معنایی با آزمونِ
                        برابری tests/fe01-typed-parity.js تضمین می‌شود)

   در مرورگر: global به نام FormKit · در Node: module.exports
   هیچ DOM یا localStorage ای فرض نمی‌شود؛ هر دو به‌جای خود تزریق می‌شوند.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';
(function () {

/* ──────────────────────── ۱) Debounce ───────────────────────────
   trailing: تابع فقط وقتی «سکوت» برقرار شود صدا زده می‌شود و تنها
   آخرین آرگومان‌ها مهم‌اند. cancel/pending برای آزمون و فرم‌های حساس. */
function debounce(fn, wait) {
  if (typeof fn !== 'function') throw new TypeError('debounce: fn must be a function');
  const w = Math.max(0, Number.isFinite(wait) ? Number(wait) : 300);
  let timer = null;
  let lastArgs = null;
  let self = null;
  function debounced(...args) {
    lastArgs = args;
    self = this;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const a = lastArgs, s = self;
      lastArgs = null; self = null;
      fn.apply(s, a);
    }, w);
  }
  debounced.cancel = function () { if (timer) clearTimeout(timer); timer = null; lastArgs = null; self = null; };
  debounced.pending = function () { return !!timer; };
  return debounced;
}

/* ─────────────── ۲) کش دادهٔ پایدار (نسخه‌دار) ───────────────
   برای داده‌ای است که (الف) به‌ندرت عوض می‌شود (فهرست‌ها/تعاریف)،
   (ب) راز/توکن/رمز در آن نیست، (ج) اشتباه بودن آن قابل‌جبران است.
   هرگز برای دادهٔ زنده یا محرمانه استفاده نشود.

   قرارداد:
   • scope اجباری است — مثلاً 'school:3|user:42'. دامنه در پیشوند کلید
     ذخیره‌سازی می‌نشیند؛ دو دامنه هیچ‌وقت یک Entry را نمی‌خوانند.
   • نسخه (version): با تغییر قالب/محتوای کش، نسخه را بالا ببرید؛ همهٔ
     Entry های نسخهٔ قبلی بی‌اعتبار می‌شوند (ابطال «یک‌جا»).
   • TTL: Entry منقضی‌شده هرگز به‌عنوان دادهٔ تازه برگردانده نمی‌شود؛
     با allowStale:true برای stale-while-revalidate بازمی‌گردد.
   • invalidate(key) / invalidateAll(): ابطال صریح (مثلاً پس از ذخیرهٔ
     تعاریف تازه) — کش هیچ‌وقت «خودش» تصمیم به تازگی نمی‌گیرد.
   • خرابی Entry (JSON نامعتبر/نسخهٔ ناسازگار) ⇒ حذف و miss، هرگز خطا. */
const CACHE_TAG = 'payesh.stablecache.v1';

/* هش پایدار و کوتاه برای دامنه (djb2 x2) — فقط برای تفکیک کلیدهاست، نه امنیت */
function scopeHash(s) {
  const str = String(s);
  let h1 = 0x811c9dc5, h2 = 0x9e3779b1 >>> 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 31) + c + (h2 >>> 3)) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function defaultStorage() {
  try { if (typeof localStorage !== 'undefined' && localStorage) return localStorage; } catch (e) { /* حالت خصوصی */ }
  return null;
}

const CACHE_DEFAULTS = { ttlMs: 24 * 3600 * 1000, version: 1 };

function createStableCache(options) {
  const o = options || {};
  const scope = String(o.scope || '').trim();
  if (!scope) throw new Error('stable_cache_scope_required');
  const version = Math.max(1, Number(o.version || CACHE_DEFAULTS.version) || 1);
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const ttlMs = Math.max(1, Number(o.ttlMs || CACHE_DEFAULTS.ttlMs) || CACHE_DEFAULTS.ttlMs);
  const storage = o.storage === undefined ? defaultStorage() : o.storage;
  const prefix = CACHE_TAG + '.' + version + '.' + scopeHash(scope) + '.';
  const mem = new Map();

  const fullKey = (key) => prefix + String(key);

  function readEntry(key) {
    if (mem.has(key)) return mem.get(key);
    if (!storage) return null;
    let raw = null;
    try { raw = storage.getItem(fullKey(key)); } catch (e) { return null; }
    if (raw == null) return null;
    let entry = null;
    try { entry = JSON.parse(raw); } catch (e) {
      try { storage.removeItem(fullKey(key)); } catch (_) { /* noop */ }
      return null;                                    /* Entry خراب ⇒ miss */
    }
    if (!entry || typeof entry !== 'object' || entry.v !== version) return null;   /* نسخهٔ ناسازگار */
    mem.set(key, entry);
    return entry;
  }

  function isStale(entry) { return entry.exp != null && now() >= entry.exp; }

  /* get(key)            → { value, stale:false, updatedAt } | null (منقضی ⇒ حذف و miss)
     get(key,{allowStale}) → همان با stale:true برای stale-while-revalidate */
  function get(key, opts) {
    const entry = readEntry(key);
    if (!entry) return null;
    if (isStale(entry)) {
      if (opts && opts.allowStale) return { value: entry.value, stale: true, updatedAt: entry.at };
      /* ابطال صریح Entry منقضی */
      mem.delete(key);
      if (storage) { try { storage.removeItem(fullKey(key)); } catch (e) { /* noop */ } }
      return null;
    }
    return { value: entry.value, stale: false, updatedAt: entry.at };
  }

  function set(key, value, opts) {
    const ttl = Math.max(1, Number((opts && opts.ttlMs) || ttlMs) || ttlMs);
    const entry = { v: version, at: now(), exp: now() + ttl, value };
    mem.set(key, entry);
    if (!storage) return true;
    try { storage.setItem(fullKey(key), JSON.stringify(entry)); return true; }
    catch (e) { return false; }                /* پرشدن/حالت خصوصی ⇒ فقط همین‌زبانه */
  }

  function invalidate(key) {
    mem.delete(key);
    if (storage) { try { storage.removeItem(fullKey(key)); } catch (e) { /* noop */ } }
  }

  /* ابطال یک‌جای همهٔ Entry های «همین دامنه» (مثل خروج کاربر یا تغییر تعاریف) */
  function invalidateAll() {
    mem.clear();
    if (!storage) return;
    let keys = [];
    try {
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(prefix)) keys.push(k);
      }
      for (const k of keys) storage.removeItem(k);
    } catch (e) { /* noop */ }
  }

  /* ساخت دامنهٔ استاندارد مدرسه/کاربر — تنها شکل مجاز مرزبندی */
  function scopeOf(school, user, role) {
    const s = school == null || school === '' ? 'none' : String(school);
    const u = user == null || user === '' ? 'anon' : String(user);
    return 'school:' + s + '|user:' + u + (role ? '|role:' + String(role) : '');
  }

  return { get, set, invalidate, invalidateAll, scopeOf, prefix, scope, version, ttlMs };
}

/* ───────────── ۳) قفل هم‌زمانِ دکمهٔ ارسال ─────────────
   disabled + aria-busy + کلاس is-busy (spinner موجود) روی خودِ عنصر؛
   قفل در حافظهٔ عنصر هم ثبت می‌شود تا کلیک کیبورد هم دیده نشود.
   unlock در finally (runSubmit) ⇒ خطا هرگز دکمه را قفل نمی‌گذارد. */
function isSubmitLocked(el) { return !!(el && el.__fkLocked); }

function lockSubmit(el) {
  if (!el || isSubmitLocked(el)) return null;
  el.__fkLocked = true;
  el.__fkPrev = {
    disabled: !!el.disabled,
    ariaBusy: el.getAttribute ? el.getAttribute('aria-busy') : null,
  };
  if ('disabled' in el) el.disabled = true;
  if (el.setAttribute) el.setAttribute('aria-busy', 'true');
  if (el.classList) el.classList.add('is-busy');
  let unlocked = false;
  return function unlock() {
    if (unlocked) return;
    unlocked = true;
    el.__fkLocked = false;
    const prev = el.__fkPrev || { disabled: false, ariaBusy: null };
    if ('disabled' in el) el.disabled = prev.disabled;
    if (el.setAttribute && el.getAttribute) {
      if (prev.ariaBusy == null) el.removeAttribute('aria-busy');
      else el.setAttribute('aria-busy', prev.ariaBusy);
    }
    if (el.classList) el.classList.remove('is-busy');
    el.__fkPrev = null;
  };
}

/* اجرای یک ارسال با قفل تضمینی؛ فراخوانی دوم حین اجرا نادیده گرفته می‌شود */
async function runSubmit(el, fn) {
  if (typeof fn !== 'function') throw new TypeError('runSubmit: fn must be a function');
  const unlock = lockSubmit(el);
  if (!unlock) return { ok: false, skipped: true, reason: 'locked' };
  try {
    const result = await fn();
    return { ok: true, result };
  } finally { unlock(); }
}

/* ───────────── ۴) اعتبارسنجی تایپ‌شدهٔ بدنه ─────────────
   همان معناشناسی server/validate.js (با آزمون برابری مشترک):
     string{min,max,format:'phone_ir'|'iso_date'|'username',enum}
     integer{min,max} · number{min,max} · boolean
     object{shape,allowUnknown} · array{items,minLength,maxLength}
     null | any
   فیلد به‌صورت پیش‌فرض الزامی است؛ optional:true ⇒ نبودن مجاز.
   null فقط با nullable:true پذیرفته می‌شود. هیچ تبدیل ضمنی نیست:
   "۱۸" برای age یک wrong_type است نه ۱۸؛ age===null بدون nullable
   یک null_not_allowed است (تمایز «نبود»/«null»/«نوعِ نادرست»). */
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const FORMATS = {
  phone_ir: (v) => /^09\d{9}$/.test(v),
  iso_date: (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  },
  username: (v) => /^[a-z0-9._@-]{3,32}$/.test(v),
};

function validateField(schema, value, path, errors) {
  /* غایب بودن را فراخواننده می‌سنجد؛ اینجا فقط وجود را می‌سنجیم */
  if (value === null) {
    if (schema.nullable || schema.type === 'null' || schema.type === 'any') return { ok: true, value: null };
    errors.push({ path, code: 'null_not_allowed' });
    return { ok: false };
  }
  const type = schema.type || 'any';
  switch (type) {
    case 'any': return { ok: true, value };
    case 'null':
      errors.push({ path, code: 'wrong_type' });
      return { ok: false };
    case 'string': {
      if (typeof value !== 'string') { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      const s = value;
      if (schema.enum && !schema.enum.includes(s)) { errors.push({ path, code: 'bad_enum' }); return { ok: false }; }
      const min = schema.min == null ? 0 : schema.min;
      const max = schema.max == null ? Infinity : schema.max;
      if (s.length < min || s.length > max) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.format) {
        const f = FORMATS[schema.format];
        if (!f) throw new Error('unknown_format: ' + schema.format);
        if (!f(s)) { errors.push({ path, code: 'bad_format' }); return { ok: false }; }
      }
      return { ok: true, value: s };
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
        errors.push({ path, code: 'wrong_type' });
        return { ok: false };
      }
      if (type === 'integer' && !Number.isInteger(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      if (schema.min != null && value < schema.min) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.max != null && value > schema.max) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.enum && !schema.enum.includes(value)) { errors.push({ path, code: 'bad_enum' }); return { ok: false }; }
      return { ok: true, value };
    }
    case 'boolean': {
      if (typeof value !== 'boolean') { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      return { ok: true, value };
    }
    case 'array': {
      if (!Array.isArray(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      if (schema.minLength != null && value.length < schema.minLength) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.maxLength != null && value.length > schema.maxLength) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (!schema.items) return { ok: true, value: value.slice() };
      const out = [];
      let ok = true;
      for (let i = 0; i < value.length; i++) {
        const r = validateField(schema.items, value[i], path + '[' + i + ']', errors);
        if (r.ok) out.push(r.value); else ok = false;
      }
      return ok ? { ok: true, value: out } : { ok: false };
    }
    case 'object': {
      if (!isPlainObject(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      return validateObject(schema, value, path, errors);
    }
    default:
      throw new Error('unknown_type: ' + type);
  }
}

function validateObject(schema, body, path, errors) {
  const shape = (schema && schema.shape) || {};
  const allowUnknown = schema && schema.allowUnknown === true;
  const out = {};
  let ok = true;
  for (const key of Object.keys(shape)) {
    const field = shape[key];
    const present = Object.prototype.hasOwnProperty.call(body, key);
    const childPath = path ? path + '.' + key : key;
    if (!present) {
      if (field.optional) continue;
      errors.push({ path: childPath, code: 'missing' });
      ok = false;
      continue;
    }
    const r = validateField(field, body[key], childPath, errors);
    if (r.ok) out[key] = r.value; else ok = false;
  }
  if (!allowUnknown) {
    for (const key of Object.keys(body)) {
      if (!Object.prototype.hasOwnProperty.call(shape, key)) {
        errors.push({ path: path ? path + '.' + key : key, code: 'unknown_field' });
        ok = false;
      }
    }
  } else {
    for (const key of Object.keys(body)) {
      if (!Object.prototype.hasOwnProperty.call(shape, key)) out[key] = body[key];
    }
  }
  return ok ? { ok: true, value: out } : { ok: false };
}

/* validateBody(schema, body)
   schema = { shape: {...}, allowUnknown? } یا مستقیماً نقشهٔ فیلدها */
function validateBody(schema, body) {
  const errors = [];
  if (body === null || !isPlainObject(body)) {
    return { ok: false, value: null, errors: [{ path: '', code: 'not_object' }] };
  }
  const spec = schema && schema.shape ? schema : { shape: schema || {}, allowUnknown: schema && schema.allowUnknown === true };
  const r = validateObject(spec, body, '', errors);
  return { ok: !!(r && r.ok), value: r && r.ok ? r.value : null, errors };
}

/* سازندگان کوتاه‌نویسی فیلدها */
const typed = {
  string: (o) => Object.assign({ type: 'string' }, o || {}),
  integer: (o) => Object.assign({ type: 'integer' }, o || {}),
  number: (o) => Object.assign({ type: 'number' }, o || {}),
  boolean: (o) => Object.assign({ type: 'boolean' }, o || {}),
  object: (o) => Object.assign({ type: 'object' }, o || {}),
  array: (o) => Object.assign({ type: 'array' }, o || {}),
  nul: (o) => Object.assign({ type: 'null' }, o || {}),
  any: (o) => Object.assign({ type: 'any' }, o || {}),
};

const api = { debounce, createStableCache, scopeHash, isSubmitLocked, lockSubmit, runSubmit, validateBody, typed, FORMATS, CACHE_TAG };
if (typeof module === 'object' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.FormKit = api;

})();
