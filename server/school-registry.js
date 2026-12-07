'use strict';
/* ═══════════════════════════════════════════════════════════════════
   مدارس، درخواست ثبت‌نام و اشتراک — برگردان از p2 (ردیف ۱۴۵ · ADR 126 §۱۶)
   ───────────────────────────────────────────────────────────────────
   پنل مالک فهرست مدارس و سیاست اشتراک را رمزشده در صندوقچه می‌نویسد؛ سرور مدرسه
   (که همین حالا تنظیم دیتابیس مالک را دنبال می‌کند، server/cloud-control.js) آن را
   می‌خواند. برنامهٔ کاربران هرگز کلید صندوقچه ندارد و فقط با سرور مدرسه حرف می‌زند.

   قرارداد schools v1 (Node = Dart؛ بردار مشترک docs/cloud/contracts/schools-vectors.json):
     <prefix>schools/registry.json        فهرست مدارس + سیاست اشتراک   kind=payesh-school-registry (پنل مالک)
     <prefix>schools/req/<id>.json        درخواست ثبت‌نام مدرسهٔ جدید  kind=payesh-school-request  (سرور مدرسه)
     <prefix>schools/pay/<id>.json        پرداخت اشتراک                 kind=payesh-sub-payment     (سرور مدرسه)
     <prefix>schools/ack/<school_id>.json رسید سرورِ میزبان مدرسه       kind=payesh-school-ack      (سرور مدرسه)
     <prefix>schools/trial/<key>.json     دفتر «آزمایشی یک بار برای هر دستگاه» kind=payesh-sub-trial (سرور مدرسه)
   پاکت: همان {v:1, kind, rev, alg:"HKDF-SHA256/A256GCM", nonce, ct} سرور کمکی، با نمک
   "payesh/schools". فقط دارندهٔ کلید همان صندوقچه (پنل مالک و سرورهای مدرسه) بازش می‌کند.

   قواعد p2 که بی‌تغییر آمده‌اند (src/js/23-subscription.js، 38-plans-backup.js، 09-schools.js):
     • پلن‌ها ماهانه/فصلی/سالانه (۱/۳/۱۲ ماه، هر ماه ۳۰ روز) با قیمت‌های پیش‌فرض p2؛
     • تمدید از تاریخ پایان فعلی (اگر هنوز فعال است) وگرنه از امروز؛ کد پیگیری SUB-xxxxxxxx؛
     • دورهٔ آزمایشی پیش‌فرض ۲۱ روز، «هدیه» (gift) و «بازنشانی» (reset) از پنل مالک؛
     • وضعیت‌ها trial / active / expired / none؛ غیرفعال کردن مدرسه ورود را می‌بندد.
   خواستهٔ مالک (افزوده بر p2):
     • برای هر نقش «اشتراکی» یا «رایگان»؛ نقش اشتراکی تا پرداخت و تأیید کار نمی‌کند؛
     • آزمایشی فقط یک بار برای هر دستگاه — حتی پس از حذف و نصب دوباره (شناسهٔ سخت‌افزاری
       دستگاه، درهم‌سازی‌شده، در دفتر سراسری صندوقچه)؛
     • درگاه پرداخت: مالک فقط «پیوند درگاه» (و در صورت وجود «پیوند تأیید») را در پنل وارد
       می‌کند؛ تا آن زمان «ثبت رسید» با تأیید مالک کار می‌کند.
   ردیف ۱۴۹ (درخواست مالک ۱۴۰۵/۰۸/۲۲):
     • هر نقش «نیاز به اشتراک / رایگان» + قیمت ماهانه و سالانهٔ جداگانه به ریال (role_plans)؛
       پلن فصلی دیگر ارائه نمی‌شود (پرداخت‌های قدیمی همچنان خوانده می‌شوند)؛
     • ماهانه ۳۱ روز، سالانه مبلغ کامل؛ همه در ۳۱ شهریور تمام می‌شوند (server/academic-year.js)؛
     • از ۱ تیر هشدار تمدید به مدیران؛ مالک می‌تواند پرداخت تأییدشده را «لغو» کند.
   ═══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const ay = require('./academic-year');
const s3mem = require('./s3mem');
const { trustFetch } = require('./s3-https');
const { nowISO, verifySecret, normDigits } = require('./util');
const schoolProfile = require('./school-profile');
const schoolFinance = require('./school-finance');

const SALT = Buffer.from('payesh/schools', 'utf8');
const INFO = Buffer.from('v1', 'utf8');
const ALG = 'HKDF-SHA256/A256GCM';
const K = {
  registry: 'payesh-school-registry',
  request: 'payesh-school-request',
  payment: 'payesh-sub-payment',
  ack: 'payesh-school-ack',
  trial: 'payesh-sub-trial',
};
const DIR = { registry: 'schools/registry.json', req: 'schools/req/', pay: 'schools/pay/', ack: 'schools/ack/', trial: 'schools/trial/' };

/* ── ردیف/FE-01: idempotency سمت سرور برای ثبت‌نام و پرداخت ─────────────────
   ثبت‌نام «از دکمهٔ ثبت» دوباره فشردن آن، دو درخواست یکسان در صندوقچهٔ مالک
   می‌ساخت؛ پرداختِ درگاهی، دو ردیف pending با دو SUB-متفاوت می‌ساخت و کاربر
   می‌توانست دو بار از درگاه پول بدهد. حالا:
   • اگر کلاینت `idempotency_key` بفرستد، پاسخِ موفق ۲۴ ساعت نگه‌داری و همان
     برگردانده می‌شود (replay) — بدون نیاز به دیتابیس ابری در لحظهٔ replay.
   • پرداخت درگاهیِ pending برای همان (کاربر، پلن) تا ۱۵ دقیقه بازاستفاده
     می‌شود؛ کلیکِ دوباره ردیف تازه نمی‌سازد.
   • اجرای هم‌زمان (double-tap در همان لحظه) با «یک اجرای مشترک» (inflight)
     بسته می‌شود: هر دو فراخواننده همان پاسخ را می‌گیرند. */
const IDEM_KEY_RE = /^[A-Za-z0-9._:-]{8,120}$/;
const REG_IDEM_TTL_MS = 24 * 3600 * 1000;
const REG_IDEM_KEEP = 200;

/* کلید نامعتبر ⇒ null؛ غایب ⇒ ''؛ معتبر ⇒ خودش */
function idemKeyOf(v) {
  if (v == null || v === '') return '';
  const k = String(v).trim();
  return IDEM_KEY_RE.test(k) ? k : null;
}
const idemHash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');

function idemLookup(store, key) {
  if (!key) return null;
  try {
    const rec = store.getMeta('regidem:' + idemHash(key), null);
    if (!rec || typeof rec !== 'object') return null;
    const at = Date.parse(rec.at || '');
    if (!Number.isFinite(at) || Date.now() - at > REG_IDEM_TTL_MS) return null;
    return rec.response && rec.response.ok ? rec.response : null;
  } catch (e) { return null; }
}
function idemRemember(store, key, response) {
  if (!key || !response || !response.ok) return;
  const h = idemHash(key);
  try {
    store.setMeta('regidem:' + h, { at: new Date().toISOString(), response });
    const list = store.getMeta('regidem:index', []);
    const next = (Array.isArray(list) ? list : []).filter(e => e && e.h !== h);
    next.push({ h, at: new Date().toISOString() });
    while (next.length > REG_IDEM_KEEP) {
      const drop = next.shift();
      try { store.db.prepare('DELETE FROM meta WHERE key=?').run('regidem:' + drop.h); } catch (e) { /* noop */ }
    }
    store.setMeta('regidem:index', next);
  } catch (e) { /* حافظهٔ کلید نباید نوشتن را بشکند */ }
}

/* یک اجرای مشترک به‌ازای هر کلید در حافظهٔ همین فرایند (double-tap هم‌زمان) */
const inflightOps = new Map();
function inflightOnce(key, fn) {
  if (!key) return fn();
  const hit = inflightOps.get(key);
  if (hit) return hit;
  const p = (async () => fn())();
  inflightOps.set(key, p);
  const done = () => inflightOps.delete(key);
  p.then(done, done);
  return p;
}

/* p2 — SUB_PLANS / PLAN_DEFS / SUB_DEFAULTS */
const PLANS = [
  { key: 'monthly', title: 'ماهانه', months: 1, price: 250000 },
  { key: 'seasonal', title: 'فصلی', months: 3, price: 650000 },
  { key: 'yearly', title: 'سالانه', months: 12, price: 2200000 },
];
const ROLES = ['manager', 'deputy', 'teacher', 'student', 'parent'];
/* ردیف ۱۴۹: فقط ماهانه و سالانه برای هر نقش؛ null = آن پلن برای آن نقش ارائه نمی‌شود */
const OFFERED = ['monthly', 'yearly'];
const PLAN_RULE = 'ay1';
const DEFAULTS = {
  trial_enabled: true,
  trial_days: 21,
  paywall_enabled: true,
  roles: { manager: 'required', deputy: 'free', teacher: 'free', student: 'free', parent: 'required' },
  gateway: { pay_url: '', verify_url: '' },
  receipt_enabled: true,
  receipt_note: '',
};
const LEVELS = ['پیش‌دبستانی', 'ابتدایی', 'متوسطه اول', 'متوسطه دوم'];
const DAY_MS = 24 * 3600_000;
/* ردیف ۱۶۶: همان قاعدهٔ server/auth.js — حرف انگلیسی/رقم/. _ - @، ۳ تا ۳۲، فقط‌رقم هم درست */
const USERNAME_RE = /^[a-z0-9._@-]{3,32}$/;
/* نام کاربری به شکل یکتا: ارقام فارسی/عربی ⇒ لاتین؛ با حرف ⇒ حروف کوچک، بی‌حرف ⇒ فقط رقم */
function normLogin(v) {
  const raw = String(v == null ? '' : v).trim();
  return /[A-Za-z]/.test(raw) ? raw.replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660)).toLowerCase() : normDigits(raw);
}
const ID_RE = /^[0-9]{13}-[0-9a-f]{16}$/;
const DEV_RE = /^[0-9a-f]{64}$/;
const PAY_RE = /^SUB-[0-9A-F]{8}$/;
const INTERVAL_MS = 30_000;
/* ردیف ۱۹۸: رسیدِ بی‌تغییر دوره‌ای تازه می‌شود تا نوشتن در صندوقچه منفجر نشود.
   ردیف ۲۱۶: فاصلهٔ تازه‌سازی ۲ دقیقه شد و پنجرهٔ «آنلاین» پنل مالک دقیقاً از همین‌جا
   حساب می‌شود (schoolPresenceWindow = ۵ دقیقه در پنل) تا هیچ پنلی آنلاینِ دروغین یا
   آفلاینِ دروغین نشان ندهد. */
const ACK_REFRESH_MS = 2 * 60_000;

class RegistryError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/* ── پاکت ─────────────────────────────────────────────────────────── */
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64u(s, len) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw new RegistryError('bad_format');
  const b = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (b64u(b) !== s || (len && b.length !== len)) throw new RegistryError('bad_format');
  return b;
}
const keyFor = (secret) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(secret), 'utf8'), SALT, INFO, 32));
const aadFor = (kind, rev) => Buffer.from(kind + '/v1/' + rev, 'utf8');

function seal(secret, kind, rev, plainText, nonce) {
  const n = nonce ? Buffer.from(nonce) : crypto.randomBytes(12);
  if (n.length !== 12) throw new RegistryError('bad_nonce');
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(secret), n);
  c.setAAD(aadFor(kind, rev));
  const ct = Buffer.concat([c.update(Buffer.from(plainText, 'utf8')), c.final(), c.getAuthTag()]);
  return { v: 1, kind, rev, alg: ALG, nonce: b64u(n), ct: b64u(ct) };
}
function open(secret, kind, env) {
  if (!env || typeof env !== 'object' || env.v !== 1 || env.kind !== kind || env.alg !== ALG) throw new RegistryError('bad_format');
  const rev = env.rev;
  if (!Number.isSafeInteger(rev) || rev <= 0) throw new RegistryError('bad_format');
  const n = unb64u(env.nonce, 12);
  const ct = unb64u(env.ct);
  if (ct.length < 17) throw new RegistryError('bad_format');
  let text;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), n);
    d.setAAD(aadFor(kind, rev));
    d.setAuthTag(ct.subarray(ct.length - 16));
    text = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8');
  } catch (e) { throw new RegistryError('open_failed'); }
  let plain;
  try { plain = JSON.parse(text); } catch (e) { throw new RegistryError('bad_plain'); }
  if (!plain || typeof plain !== 'object' || plain.v !== 1) throw new RegistryError('bad_plain');
  return { rev, plain };
}

async function readEnv(cfg, key, kind) {
  let text;
  try { text = await s3mem.get(cfg, key); } catch (e) {
    if (e && e.status === 404) return null;
    throw e;
  }
  try { return open(cfg.secret, kind, JSON.parse(text)); } catch (e) { return { invalid: true }; }
}
const writeEnv = (cfg, key, kind, rev, plain) =>
  s3mem.put(cfg, key, JSON.stringify(seal(cfg.secret, kind, rev, JSON.stringify(plain))));

/* ── تنظیمات و فهرست ──────────────────────────────────────────────── */
const META = { ackLast: 'schools:ack_last', registry: 'schools:registry', bound: 'schools:bound', subs: 'sub:state', applied: 'sub:applied', mine: 'schools:my_requests', trials: 'sub:trials' };

function cloud(store) {
  const c = s3mem.usingMeta(store).get();
  /* ردیف ۱۶۷: سرور مدرسهٔ میزبانی‌شده دادهٔ خودش را زیر <prefix>h/<id>/ دارد؛ پرونده‌های
     مشترک مالک (فهرست مدارس، پرداخت، رسید، آزمایشی) همان پیشوند اصلی است */
  return c && c.enabled ? require('./hosting').withControlPrefix(store, c) : null;
}

function settingsOf(plain) {
  const s = (plain && plain.settings) || {};
  const roles = Object.assign({}, DEFAULTS.roles);
  for (const [r, v] of Object.entries(s.roles || {})) if (v === 'required' || v === 'free') roles[r] = v;
  const plans = Array.isArray(s.plans) && s.plans.length
    ? s.plans.filter(p => p && PLANS.some(d => d.key === p.key)).map(p => {
      const d = PLANS.find(x => x.key === p.key);
      const price = Number(p.price);
      return { key: d.key, title: d.title, months: d.months, price: Number.isFinite(price) && price >= 0 ? Math.round(price) : d.price };
    })
    : PLANS.map(p => Object.assign({}, p));
  const days = Number(s.trial_days);
  const g = s.gateway || {};
  return {
    trial_enabled: s.trial_enabled === undefined ? DEFAULTS.trial_enabled : !!s.trial_enabled,
    trial_days: Number.isInteger(days) && days >= 0 && days <= 365 ? days : DEFAULTS.trial_days,
    paywall_enabled: s.paywall_enabled === undefined ? DEFAULTS.paywall_enabled : !!s.paywall_enabled,
    roles,
    plans,
    gateway: { pay_url: safeUrl(g.pay_url), verify_url: safeUrl(g.verify_url) },
    receipt_enabled: s.receipt_enabled === undefined ? true : !!s.receipt_enabled,
    receipt_note: String(s.receipt_note || '').slice(0, 400),
    domain: String((plain && plain.domain) || '').slice(0, 200),
    role_plans: rolePlansOf(s, plans),
  };
}

/* قیمت هر نقش: role_plans جدید؛ وگرنه از فهرست قدیمی plans (همان قیمت برای همهٔ نقش‌ها) */
function rolePlansOf(s, legacyPlans) {
  const out = {};
  const rp = s && s.role_plans && typeof s.role_plans === 'object' ? s.role_plans : null;
  for (const r of ROLES) {
    out[r] = {};
    for (const k of OFFERED) {
      let v;
      if (rp) v = rp[r] && typeof rp[r] === 'object' ? rp[r][k] : null;
      else { const lp = legacyPlans.find(p => p.key === k); v = lp ? lp.price : null; }
      const n = Number(v);
      out[r][k] = v != null && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
    }
  }
  return out;
}

/* پلن‌های ارائه‌شده به یک نقش */
function plansFor(st, role) {
  const rp = (st.role_plans && st.role_plans[role]) || {};
  return OFFERED.filter(k => rp[k] != null).map(k => {
    const d = PLANS.find(x => x.key === k);
    return { key: k, title: d.title, months: d.months, price: rp[k] };
  });
}

/* پایان مؤثر: رکوردهای پیش از ردیف ۱۴۹ هم در پایان سال تحصیلیِ شروعشان تمام می‌شوند */
function effectiveEnd(rec, now) {
  if (!rec || !rec.end) return 0;
  const end = Date.parse(rec.end) || 0;
  if (rec.rule === PLAN_RULE) return end;
  const start = Date.parse(rec.start || '') || Math.min(end, now);
  return Math.min(end, ay.yearEndMs(start));
}
function safeUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  try {
    const x = new URL(s.replace(/\{[a-z_]+\}/g, 'x'));
    return x.protocol === 'https:' || x.protocol === 'http:' ? s.slice(0, 600) : '';
  } catch (e) { return ''; }
}

function registry(store) {
  const r = store.getMeta(META.registry, null);
  return r && r.plain && Array.isArray(r.plain.schools) ? r : null;
}
const boundOf = (store) => store.getMeta(META.bound, null);
function schoolOf(store) {
  const reg = registry(store);
  const b = boundOf(store);
  if (!reg || !b) return null;
  return reg.plain.schools.find(s => s.id === b.school_id) || null;
}

/* ── خواندن فهرست از صندوقچه ─────────────────────────────────────── */
async function pullRegistry(store, cfg) {
  const r = await readEnv(cfg, cfg.prefix + DIR.registry, K.registry);
  if (!r || r.invalid) return registry(store);
  const old = registry(store);
  if (!old || r.rev >= old.rev) store.setMeta(META.registry, { rev: r.rev, plain: r.plain, at: nowISO() });
  return registry(store);
}

/* ── اشتراک‌ها (روی همین سرور) ─────────────────────────────────────── */
function subsState(store) {
  const s = store.getMeta(META.subs, null);
  return s && typeof s === 'object' && s.users ? s : { users: {}, payments: [] };
}
const saveSubs = (store, s) => store.setMeta(META.subs, s);

function userSub(state, uid) {
  return state.users[String(uid)] || null;
}

/* ردیف ۱۹۲: دفتر همهٔ اشتراک‌های یک کاربر (آزمایشی، خرید، هدیه، لغو، بازنشانی) — همیشه می‌ماند
   تا کاربر و مالک «همهٔ اشتراک‌های خریداری‌شده» را ببینند؛ بیشینه ۱۰۰ ردیف آخر. */
const LOG_MAX = 100;
function logSub(rec, entry, now) {
  const log = Array.isArray(rec.log) ? rec.log : [];
  log.push(Object.assign({ at: new Date(now).toISOString() }, entry));
  rec.log = log.slice(-LOG_MAX);
  return rec;
}

/* ردیف ۱۹۷-Q03 (F30/F22/F23، اصل ۰٫۴ سند جامع): ولی بدون اشتراک هم نمره، حضور، برنامه و مرخصی
   فرزندش را می‌بیند — «هستهٔ رایگان». پیش‌تر نقش «اشتراکی» بی‌اشتراک هیچ امکانی نداشت و چون
   پیش‌فرض مالک parent:'required' است، همهٔ ولی‌ها پشت دیوار می‌ماندند. اطلاعیه، انضباط، تکلیف،
   امتحان و بقیه همچنان اشتراکی‌اند. فقط برای قفلِ اشتراک — مدرسهٔ غیرفعال/حذف‌شده همچنان بسته است.
     FREE_CORE[role]        نام بخش‌ها برای برنامه (منو)
     FREE_CORE_READ         کالکشن‌هایی که pull برمی‌گرداند (پایه + همان چهار بخش)
     FREE_CORE_WRITE        کالکشن‌هایی که push می‌پذیرد (درخواست مرخصی / موجه کردن غیبت) */
const FREE_CORE = { parent: ['grades', 'attendance', 'schedule', 'leaves'] };
const FREE_CORE_READ = ['schools', 'school_years', 'users', 'classes', 'subjects', 'lookups', 'parent_links',
  'schedule', 'bell_schedules', 'substitutions', 'calendar', 'attendance', 'grades', 'leaves'];
const FREE_CORE_WRITE = ['leaves'];
function freeCoreOf(role) { return FREE_CORE[String(role || '')] || null; }

/* وضعیت دسترسی یک کاربر — همان «effectiveAccess» p2 با سیاست نقش مالک */
function gate(store, user, { now = Date.now() } = {}) {
  const reg = registry(store);
  const b = boundOf(store);
  if (!reg || !b || !user) return { managed: false, access: true, status: 'free' };
  const sch = reg.plain.schools.find(s => s.id === b.school_id);
  if (!sch) return { managed: true, access: false, status: 'school_removed' };
  if (sch.active === false) return { managed: true, access: false, status: 'school_inactive' };
  const st = settingsOf(reg.plain);
  /* ردیف ۱۸۷: نقشِ کاربر «vice» است ولی سیاستِ قیمتِ مالک با کلیدِ «deputy» ذخیره می‌شود */
  const role = String(user.role || '') === 'vice' ? 'deputy' : String(user.role || '');
  const policy = st.roles[role] || 'free';
  const base = {
    managed: true, role, policy, school: sch.name || '',
    plans: plansFor(st, role), trial_days: st.trial_days,
    year_end: ay.iso(ay.yearEndMs(now)), renew_open: ay.iso(ay.renewOpenMs(now)),
    gateway: !!st.gateway.pay_url, receipt: st.receipt_enabled, receipt_note: st.receipt_note,
  };
  /* ردیف ۱۶۷: مالک می‌تواند هر دو گزینهٔ ماهانه و سالانهٔ یک نقش را بردارد (یا قیمت را صفر کند)
     ⇒ آن نقش رایگان است، حتی اگر «اشتراک لازم» مانده باشد — کاربر بی‌راه پرداخت پشت دیوار نمی‌ماند */
  const paid = base.plans.some(p => Number(p.price) > 0);
  if (!st.paywall_enabled || policy !== 'required' || !paid) return Object.assign(base, { access: true, status: 'free', policy: paid ? policy : 'free' });
  const state = subsState(store);
  const rec = userSub(state, user.id);
  const endMs = effectiveEnd(rec, now);
  const active = endMs > now && rec.status !== 'cancelled';
  const pending = state.payments.filter(p => p.uid === user.id && p.status === 'pending').map(publicPayment);
  const fc = active ? null : freeCoreOf(role);
  return Object.assign(base, fc ? { free_core: fc } : {}, {
    access: active,
    status: active ? (rec.status || 'active') : (rec && rec.status === 'cancelled' ? 'cancelled' : rec && rec.end ? 'expired' : 'none'),
    plan: rec ? rec.plan || null : null,
    end: endMs ? ay.iso(endMs) : null,
    days_left: active ? Math.max(0, Math.ceil((endMs - now) / DAY_MS)) : 0,
    /* هشدار تمدید فقط برای مدیر مدرسه، از ۱ تیر تا وقتی اشتراک سال بعد خریده نشده */
    renew_warning: (role === 'manager' || role === 'deputy') && ay.renewWarning(now, endMs),
    trial_available: st.trial_enabled && st.trial_days > 0 && !(rec && rec.trial_used),
    pending,
  });
}

function publicPayment(p) {
  return { id: p.id, plan: p.plan, amount: p.amount, method: p.method, status: p.status, ref: p.ref || null, created_at: p.created_at };
}

/* ردیف ۱۹۲: گزارش کامل همین کاربر — همهٔ پرداخت‌ها (با نتیجه و دلیل رد/لغو) و همهٔ اشتراک‌ها.
   فقط دادهٔ خودِ کاربر؛ پارامترهای درگاه و پرچم‌های داخلی بیرون نمی‌روند. */
function historyRow(p) {
  return Object.assign(publicPayment(p), {
    months: p.months || null,
    paid_at: p.paid_at || null,
    reason: p.status === 'rejected' || p.status === 'cancelled' ? p.reason || null : null,
    awaiting_owner: p.status === 'pending' ? (p.method === 'receipt' || !!p.awaiting_owner) : false,
    period_start: p.period_start || null,
    period_end: p.period_end || null,
  });
}
function periodsOf(rec, payments, now) {
  const log = rec && Array.isArray(rec.log) ? rec.log : [];
  const out = [];
  const seen = new Set();
  for (const e of log) {
    if (!e || !['trial', 'paid', 'gift'].includes(e.kind)) continue;
    if (e.payment) seen.add(e.payment);
    out.push({ kind: e.kind, plan: e.plan || e.kind, start: e.start || e.at || null, end: e.end || null, payment: e.payment || null, amount: e.amount == null ? null : e.amount, at: e.at || null });
  }
  /* پرداخت‌های تأییدشدهٔ پیش از ردیف ۱۹۲ (بی‌دفتر) هم در فهرست می‌آیند */
  for (const p of payments) {
    if (p.status !== 'paid' && !(p.status === 'cancelled' && p.paid_at)) continue;
    if (seen.has(p.id)) continue;
    out.push({ kind: 'paid', plan: p.plan, start: p.period_start || p.paid_at || null, end: p.period_end || null, payment: p.id, amount: p.amount, at: p.paid_at || null });
  }
  /* آزمایشیِ پیش از ردیف ۱۹۲ */
  if (rec && rec.plan === 'trial' && rec.start && !out.some(x => x.kind === 'trial')) {
    out.push({ kind: 'trial', plan: 'trial', start: rec.start, end: rec.end || null, payment: null, amount: null, at: rec.start });
  }
  const cancelled = new Set(payments.filter(p => p.status === 'cancelled').map(p => p.id));
  for (const x of out) {
    const endMs = Date.parse(x.end || '') || 0;
    x.state = x.payment && cancelled.has(x.payment) ? 'cancelled'
      : (Date.parse(x.start || '') || 0) > now ? 'upcoming'
      : endMs > now ? 'current' : 'ended';
  }
  /* اشتراکی که مالک لغو کرده (بی‌پرداخت، مثل هدیه) دیگر «جاری» نیست */
  if (rec && rec.status === 'cancelled') for (const x of out) if (x.state === 'current' || x.state === 'upcoming') x.state = 'cancelled';
  out.sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));
  return out.slice(0, LOG_MAX);
}
function history(store, user, { now = Date.now() } = {}) {
  const g = gate(store, user, { now });
  if (!user) return { ok: true, sub: g, payments: [], periods: [] };
  const state = subsState(store);
  const mine = state.payments.filter(p => p && Number(p.uid) === Number(user.id));
  const rec = userSub(state, user.id);
  return {
    ok: true, sub: g,
    payments: mine.slice().reverse().slice(0, 200).map(historyRow),
    periods: periodsOf(rec, mine, now),
  };
}

/* آزمایشی: یک بار برای هر کاربر و یک بار برای هر دستگاه (دفتر سراسری صندوقچه) */
const trialKey = (deviceHash) => crypto.createHash('sha256').update('payesh-trial/v1:' + deviceHash).digest('hex');

async function startTrial(store, user, deviceHash, { now = Date.now() } = {}) {
  /* FE-01: double-tap شروع آزمایشی ⇒ یک اجرای مشترک برای هر کاربر */
  return inflightOnce('trial:' + Number(user.id), () => startTrialInner(store, user, deviceHash, { now }));
}
async function startTrialInner(store, user, deviceHash, { now = Date.now() } = {}) {
  const g = gate(store, user, { now });
  if (!g.managed || g.policy !== 'required' || g.status === 'free') return { ok: false, error: 'not_required' };
  if (g.access) return { ok: false, error: 'already_active' };
  if (!g.trial_available) return { ok: false, error: 'trial_unavailable' };
  const dh = String(deviceHash || '').toLowerCase();
  if (!DEV_RE.test(dh)) return { ok: false, error: 'bad_device' };
  const key = trialKey(dh);
  const local = store.getMeta(META.trials, []) || [];
  if (local.includes(key)) return { ok: false, error: 'trial_used_device' };
  const cfg = cloud(store);
  if (!cfg) return { ok: false, error: 'trial_check_unavailable' };
  try {
    const prev = await readEnv(cfg, cfg.prefix + DIR.trial + key + '.json', K.trial);
    if (prev) return { ok: false, error: 'trial_used_device' };
  } catch (e) { return { ok: false, error: 'trial_check_unavailable' }; }
  const b = boundOf(store);
  const days = g.trial_days;
  const rec = { v: 1, key, school_id: b.school_id, uid: user.id, role: user.role, started_at: new Date(now).toISOString(), ends_at: ay.iso(ay.daysEnd(now, days)) };
  try { await writeEnv(cfg, cfg.prefix + DIR.trial + key + '.json', K.trial, now, rec); } catch (e) { return { ok: false, error: 'trial_check_unavailable' }; }
  store.setMeta(META.trials, local.concat([key]).slice(-5000));
  const state = subsState(store);
  const cur = state.users[String(user.id)] || {};
  state.users[String(user.id)] = logSub(Object.assign(cur, { status: 'trial', plan: 'trial', start: rec.started_at, end: rec.ends_at, trial_used: true, role: user.role, rule: PLAN_RULE }),
    { kind: 'trial', plan: 'trial', start: rec.started_at, end: rec.ends_at, days }, now);
  saveSubs(store, state);
  store.audit({ user_id: user.id, role: user.role, action: 'sub_trial', collection: 'subscriptions', after: { days } });
  return { ok: true, sub: gate(store, user, { now }) };
}

const newPaymentId = () => 'SUB-' + crypto.randomBytes(4).toString('hex').toUpperCase();

function planOf(store, key, role) {
  const reg = registry(store);
  return plansFor(settingsOf(reg && reg.plain), String(role || '')).find(p => p.key === key) || null;
}

/* ردیف ۱۵۴: هیچ پرداختی گم نمی‌شود — گزارشِ ناموفق علامت می‌خورد و در هر دور تناوبی دوباره فرستاده می‌شود */
function markReported(store, id, ok) {
  const state = subsState(store);
  const row = state.payments.find(x => x.id === id);
  if (!row || !!row.unreported === !ok) return;
  if (ok) delete row.unreported; else row.unreported = true;
  saveSubs(store, state);
}
async function reportPayment(store, p) {
  const cfg = cloud(store);
  const b = boundOf(store);
  if (!cfg || !b) return false;
  let ok = false;
  try {
    const { unreported, ...clean } = p;
    await writeEnv(cfg, cfg.prefix + DIR.pay + p.id + '.json', K.payment, Date.now(), Object.assign({ v: 1, school_id: b.school_id }, clean));
    ok = true;
  } catch (e) { ok = false; }
  markReported(store, p.id, ok);
  return ok;
}
async function resendUnreported(store, max = 50) {
  const rows = subsState(store).payments.filter(x => x && x.unreported).slice(0, max);
  let n = 0;
  for (const row of rows) if (await reportPayment(store, row)) n++;
  return n;
}
/* کد پیگیری بدون فاصله/خط تیره، حروف کوچک، ارقام لاتین */
const normRef = (r) => String(r == null ? '' : r)
  .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660))
  .replace(/[\s\-_/.]/g, '').toLowerCase();

/* پنجرهٔ «در جریان»: پرداخت درگاهیِ pending همین کاربر برای همین پلن
   (تا ۱۵ دقیقهٔ پیش) دوباره به‌کار می‌رود — کلیکِ دوباره ردیف تازه نمی‌سازد
   و درگاه دو بار پول نمی‌گیرد. پس از پایان پنجره یا پس از failure، ردیف تازه. */
const OPEN_PAYMENT_WINDOW_MS = 15 * 60 * 1000;
function findOpenGatewayPayment(store, uid, planKey, now = Date.now()) {
  const state = subsState(store);
  const cutoff = now - OPEN_PAYMENT_WINDOW_MS;
  return state.payments.find(p =>
    p && Number(p.uid) === Number(uid) && String(p.plan) === String(planKey) &&
    p.method === 'gateway' && p.status === 'pending' && !p.gateway_ref &&
    p.created_at && !Number.isNaN(Date.parse(p.created_at)) && Date.parse(p.created_at) >= cutoff,
  ) || null;
}

function newPayment(store, user, plan, method, extra = {}) {
  const state = subsState(store);
  const p = Object.assign({
    id: newPaymentId(), uid: user.id, name: user.name || '', role: user.role,
    plan: plan.key, months: plan.months, amount: plan.price, method, status: 'pending', created_at: nowISO(),
  }, extra);
  state.payments.push(p);
  state.payments = state.payments.slice(-2000);
  saveSubs(store, state);
  return p;
}

/* پرداخت از درگاه: پیوند درگاه با جای‌نگهدارها ساخته می‌شود */
function fill(tpl, vals) {
  return String(tpl).replace(/\{([a-z_]+)\}/g, (m, k) => (k in vals ? encodeURIComponent(String(vals[k])) : m));
}

async function startPayment(store, user, planKey, { callbackBase } = {}) {
  const g = gate(store, user);
  if (!g.managed || g.status === 'free') return { ok: false, error: 'not_required' };
  const plan = planOf(store, planKey, user.role);
  if (!plan) return { ok: false, error: 'bad_plan' };
  const reg = registry(store);
  const st = settingsOf(reg.plain);
  if (!st.gateway.pay_url) return { ok: false, error: 'gateway_not_configured' };
  const base = String(callbackBase || st.domain || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) return { ok: false, error: 'no_callback_address' };
  /* FE-01: اجرای هم‌زمان (double-tap) ⇒ همان یک پرداخت؛ و در پنجرهٔ ۱۵دقیقه‌ای
     هم ردیف pendingِ باز موجود دوباره به‌کار می‌رود (درگاه دو بار پول نمی‌گیرد). */
  return inflightOnce('pay:' + Number(user.id) + ':' + plan.key, async () => {
    const open = findOpenGatewayPayment(store, user.id, plan.key);
    if (open) {
      const url = fill(st.gateway.pay_url, {
        amount: plan.price, amount_toman: Math.round(plan.price / 10), payment_id: open.id,
        callback: base + '/api/sub/callback?payment=' + open.id,
        description: 'اشتراک ' + plan.title + ' پایش — ' + (g.school || ''), mobile: normDigits(user.phone || ''),
      });
      return { ok: true, pay_url: url, payment: publicPayment(open), reused: true };
    }
    const p = newPayment(store, user, plan, 'gateway');
    const callback = base + '/api/sub/callback?payment=' + p.id;
    const url = fill(st.gateway.pay_url, {
      amount: plan.price, amount_toman: Math.round(plan.price / 10), payment_id: p.id, callback,
      description: 'اشتراک ' + plan.title + ' پایش — ' + (g.school || ''), mobile: normDigits(user.phone || ''),
    });
    await reportPayment(store, p);
    return { ok: true, pay_url: url, payment: publicPayment(p) };
  });
}

/* ثبت رسید (کارت‌به‌کارت و…) — تا تأیید مالک «در انتظار» */
async function submitReceipt(store, user, planKey, ref) {
  const g = gate(store, user);
  if (!g.managed || g.status === 'free') return { ok: false, error: 'not_required' };
  const plan = planOf(store, planKey, user.role);
  if (!plan) return { ok: false, error: 'bad_plan' };
  if (!g.receipt) return { ok: false, error: 'receipt_disabled' };
  const r = String(ref || '').trim();
  if (r.length < 4 || r.length > 40) return { ok: false, error: 'bad_ref' };
  /* ردیف ۱۵۴: یک رسید دو بار پذیرفته نمی‌شود (در همین مدرسه؛ میان مدرسه‌ها را موتور هوشمند مالک گزارش می‌دهد) */
  const nr = normRef(r);
  if (subsState(store).payments.some(x => x && x.ref && normRef(x.ref) === nr && x.status !== 'failed' && x.status !== 'cancelled' && x.status !== 'rejected')) {
    return { ok: false, error: 'dup_ref' };
  }
  const p = newPayment(store, user, plan, 'receipt', { ref: r });
  const sent = await reportPayment(store, p);
  return { ok: true, payment: publicPayment(p), reported: sent };
}

function markPaid(store, p, { gatewayRef = null, by = 'gateway', now = Date.now() } = {}) {
  const state = subsState(store);
  const row = state.payments.find(x => x.id === p.id);
  if (!row || row.status === 'paid') return row;
  row.status = 'paid';
  row.paid_at = new Date(now).toISOString();
  row.approved_by = by;
  if (gatewayRef) row.gateway_ref = String(gatewayRef).slice(0, 80);
  const rec = state.users[String(row.uid)] || { trial_used: false };
  const cur = rec.status === 'cancelled' ? 0 : effectiveEnd(rec, now);
  if (cur <= now) rec.start = new Date(now).toISOString();
  rec.end = ay.iso(ay.planEnd(row.plan, now, cur));
  rec.rule = PLAN_RULE;
  rec.status = 'active';
  rec.plan = row.plan;
  rec.role = row.role;
  /* ردیف ۱۹۲: بازهٔ همین خرید (تمدید پیش از پایان ⇒ از پایان قبلی) روی خود پرداخت و در دفتر */
  row.period_start = new Date(cur > now ? cur : now).toISOString();
  row.period_end = rec.end;
  logSub(rec, { kind: 'paid', plan: row.plan, start: row.period_start, end: rec.end, payment: row.id, amount: row.amount, method: row.method }, now);
  state.users[String(row.uid)] = rec;
  saveSubs(store, state);
  store.audit({ user_id: row.uid, role: row.role, action: 'sub_paid', collection: 'subscriptions', after: { id: row.id, plan: row.plan, amount: row.amount, by } });
  return row;
}

/* بازگشت از درگاه: فقط با «پیوند تأیید» مالک قطعی می‌شود؛ بدون آن، پرداخت به تأیید مالک می‌رود */
function verifyOk(j) {
  if (!j || typeof j !== 'object') return false;
  const d = j.data && typeof j.data === 'object' ? j.data : {};
  return j.ok === true || j.status === 'paid' || j.status === 'OK' || j.status === 100 || j.code === 100 ||
    d.code === 100 || d.code === 101 || j.result === 100 || j.Status === 100;
}
async function callback(store, query, { fetchImpl } = {}) {
  const id = String(query.get('payment') || '');
  if (!PAY_RE.test(id)) return { ok: false, error: 'bad_payment' };
  const state = subsState(store);
  const p = state.payments.find(x => x.id === id);
  if (!p) return { ok: false, error: 'not_found' };
  if (p.status === 'paid') return { ok: true, status: 'paid', payment: publicPayment(p) };
  const reg = registry(store);
  const st = settingsOf(reg && reg.plain);
  const params = {};
  for (const [k, v] of query.entries()) if (k !== 'payment') params[k] = String(v).slice(0, 200);
  if (!st.gateway.verify_url) {
    p.gateway_params = params;
    p.status = 'pending';
    p.awaiting_owner = true;
    saveSubs(store, state);
    await reportPayment(store, p);
    return { ok: true, status: 'pending', payment: publicPayment(p) };
  }
  let j = null;
  try {
    const f = fetchImpl || trustFetch;
    const r = await f(fill(st.gateway.verify_url, { amount: p.amount, amount_toman: Math.round(p.amount / 10), payment_id: p.id }), {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ payment_id: p.id, amount: p.amount, params }),
    });
    j = await r.json().catch(() => null);
  } catch (e) { j = null; }
  if (verifyOk(j)) {
    const d = (j && j.data) || {};
    const gref = j.ref_id || d.ref_id || j.ref || j.RefID || null;
    /* ردیف ۱۵۴: کد تراکنش درگاهی که قبلاً برای پرداخت دیگری ثبت شده ⇒ خودکار فعال نمی‌شود، به تأیید مالک می‌رود */
    if (gref && state.payments.some(x => x.id !== p.id && x.gateway_ref && normRef(x.gateway_ref) === normRef(gref))) {
      p.gateway_params = params;
      p.gateway_ref = String(gref).slice(0, 80);
      p.status = 'pending';
      p.awaiting_owner = true;
      p.flag = 'dup_gateway_ref';
      saveSubs(store, state);
      await reportPayment(store, p);
      return { ok: true, status: 'pending', payment: publicPayment(p) };
    }
    const row = markPaid(store, p, { gatewayRef: gref, by: 'gateway' });
    await reportPayment(store, row);
    return { ok: true, status: 'paid', payment: publicPayment(row) };
  }
  p.status = 'failed';
  p.gateway_params = params;
  saveSubs(store, state);
  await reportPayment(store, p);
  return { ok: false, status: 'failed', payment: publicPayment(p) };
}

/* ── دستورهای مالک: هدیه، بازنشانی، تأیید/رد پرداخت ───────────────── */
function applyOwner(store, plain, { now = Date.now() } = {}) {
  const b = boundOf(store);
  if (!b) return { applied: 0 };
  const done = new Set(store.getMeta(META.applied, []) || []);
  const state = subsState(store);
  const users = store.all('users') || [];
  let n = 0;
  for (const g of Array.isArray(plain.grants) ? plain.grants : []) {
    if (!g || !g.id || done.has('g:' + g.id) || g.school_id !== b.school_id) continue;
    const targets = users.filter(u => (g.user_id ? Number(u.id) === Number(g.user_id) : true) && (g.role ? u.role === g.role : true));
    for (const u of targets) {
      const k = String(u.id);
      if (g.kind === 'reset') {
        const prev = state.users[k];
        delete state.users[k];
        /* بازنشانی p2: رکورد اشتراک پاک می‌شود؛ دفتر دستگاه (آزمایشی) دست‌نخورده می‌ماند.
           ردیف ۱۹۲: دفتر اشتراک‌ها (تاریخچه) هم می‌ماند و خودِ بازنشانی در آن ثبت می‌شود. */
        if (prev && (prev.trial_used || Array.isArray(prev.log))) {
          state.users[k] = logSub(Object.assign(prev.trial_used ? { trial_used: true } : {}, prev.log ? { log: prev.log } : {}), { kind: 'reset' }, now);
        }
      } else if (g.kind === 'cancel') {
        /* ردیف ۱۴۹: لغو اشتراک از پنل مالک — همین حالا تمام می‌شود */
        const rec = state.users[k];
        if (rec && rec.end) { rec.end = new Date(now).toISOString(); rec.status = 'cancelled'; rec.rule = PLAN_RULE; logSub(rec, { kind: 'cancel', plan: rec.plan || null }, now); }
      } else if (g.kind === 'gift') {
        const days = Math.max(1, Math.min(3650, Number(g.days) || 0));
        const rec = state.users[k] || { trial_used: false };
        const cur = rec.status === 'cancelled' ? 0 : effectiveEnd(rec, now);
        if (cur <= now) rec.start = new Date(now).toISOString();
        rec.end = ay.iso(ay.daysEnd(now, days, cur));
        rec.rule = PLAN_RULE;
        rec.status = 'active';
        rec.plan = rec.plan && rec.plan !== 'trial' ? rec.plan : 'gift';
        rec.role = u.role;
        logSub(rec, { kind: 'gift', plan: 'gift', start: new Date(cur > now ? cur : now).toISOString(), end: rec.end, days }, now);
        state.users[k] = rec;
      }
    }
    done.add('g:' + g.id);
    n++;
  }
  saveSubs(store, state);
  const dec = plain.decisions && typeof plain.decisions === 'object' ? plain.decisions : {};
  const touched = [];
  for (const [pid, d] of Object.entries(dec)) {
    /* لغو پس از تأیید، تصمیم تازه‌ای روی همان پرداخت است ⇒ کلید جدا */
    const dk = (d && d.status === 'cancelled' ? 'c:' : 'd:') + pid;
    if (!d || done.has(dk)) continue;
    const p = subsState(store).payments.find(x => x.id === pid);
    if (!p) continue;
    if (d.status === 'approved') markPaid(store, p, { by: 'owner', now });
    else if (d.status === 'cancelled') {
      /* ردیف ۱۴۹: لغو پرداختِ تأییدشده — اشتراکی که از آن ساخته شده همین حالا تمام می‌شود */
      const s2 = subsState(store);
      const row = s2.payments.find(x => x.id === pid);
      if (row) {
        const wasPaid = row.status === 'paid';
        row.status = 'cancelled';
        row.reason = String(d.reason || '').slice(0, 200);
        const rec = s2.users[String(row.uid)];
        if (wasPaid && rec && rec.end) { rec.end = new Date(now).toISOString(); rec.status = 'cancelled'; rec.rule = PLAN_RULE; logSub(rec, { kind: 'cancel', plan: row.plan, payment: row.id }, now); }
        saveSubs(store, s2);
        store.audit({ user_id: row.uid, role: row.role, action: 'sub_cancelled', collection: 'subscriptions', after: { id: row.id } });
      }
    }
    else if (d.status === 'rejected') {
      const s2 = subsState(store);
      const row = s2.payments.find(x => x.id === pid);
      if (row && row.status !== 'paid') { row.status = 'rejected'; row.reason = String(d.reason || '').slice(0, 200); saveSubs(store, s2); }
    }
    done.add(dk);
    touched.push(pid);
    n++;
  }
  store.setMeta(META.applied, [...done].slice(-5000));
  return { applied: n, touched };
}

/* ── میزبانی مدرسه: سرور تازه با ورود مدیر، مدرسهٔ ساخته‌شده در پنل مالک را می‌گیرد ── */
/* ردیف ۱۴۶: شکل نام کاربری در ورود نخستین مدیر روی سرور تازه همان قاعدهٔ همه‌جاست
   (auth.findUserByLogin، client/app.js doLogin، LanServerRules.loginProblem در برنامهٔ بومی):
   حرف لاتین ⇒ USERNAME_RE؛ وگرنه فقط رقم (ردیف ۱۶۶: ۳ تا ۳۲ رقم — نام کاربریِ رقمی، همراه یا
   کد ملی). شکل نادرست ⇒ null، پیش از هر مقایسه با فهرست مالک. */
function loginShape(login) {
  const raw = String(login == null ? '' : login).trim();
  if (/[A-Za-z]/.test(raw)) {
    const name = normLogin(raw);
    return USERNAME_RE.test(name) ? { name } : null;
  }
  const digits = normDigits(raw);
  return /^\d{3,32}$/.test(digits) ? { digits } : null;
}

/* ردیف ۱۶۶: ورود رقمی یا همان نام کاربریِ رقمیِ مدیر است (پیش‌فرض: همراه) یا همراه مدیر */
function findManager(plain, login) {
  const k = loginShape(login);
  if (!k) return null;
  const list = (plain.schools || []).filter(s => s && s.manager);
  if (k.name) return list.find(s => normLogin(s.manager.username) === k.name) || null;
  return list.find(s => !/[A-Za-z]/.test(String(s.manager.username || '')) && normDigits(s.manager.username || '') === k.digits)
    || list.find(s => normDigits(s.manager.phone || '') === k.digits) || null;
}

function adoptSchool(store, sch, { instance } = {}) {
  const m = sch.manager || {};
  store.insert('schools', {
    name: sch.name, code: sch.code || '', level: sch.level || '', type: sch.type || 'عادی',
    school_type: sch.school_type || 'governmental', gender: sch.gender || '', shift: sch.shift || 'صبح',
    province: sch.province || '', county: sch.county || '', district: sch.district || '', city: sch.county || '',
    phone: normDigits(sch.phone || ''), landline: normDigits(sch.landline || ''), address: sch.address || '',
    work_days: sch.work_days || [0, 1, 2, 3, 4],
    area_kind: sch.area_kind === 'village' ? 'village' : 'district',
    staff_count: Number.isInteger(sch.staff_count) ? sch.staff_count : null,
    student_count: Number.isInteger(sch.student_count) ? sch.student_count : null,
    excuse_window_minutes: sch.excuse_window_minutes != null ? sch.excuse_window_minutes : 15,
    branches: sch.branches || [], fields: sch.fields || [],
    capabilities: Object.assign({}, sch.capabilities || {},
      sch.shift === 'شب' || sch.shift === 'هر دو' ? { has_evening: 1 } : {}),
    boom_goals: sch.boom_goals || '', public_goals: !!sch.public_goals,
    owner_school_id: sch.id, created_at: nowISO(),
  }, { id: 1 });
  const year = new Date().toLocaleDateString('fa-IR');
  store.insert('school_years', { title: year, active: true, school_id: 1, created_at: nowISO() }, { id: 1 });
  const manager = store.insert('users', {
    name: m.name || 'مدیر مدرسه', role: 'manager', phone: normDigits(m.phone || ''),
    national_id: normDigits(m.national_id || ''), username: normLogin(m.username),
    active: true, school_id: 1, title: 'مدیر مدرسه', created_at: nowISO(),
    password_hash: m.password_hash, phone_hash: m.password_hash, password_enc: null,
  });
  store.setMeta(META.bound, { school_id: sch.id, at: nowISO(), manager_rev: m.rev || 1, username: normLogin(m.username), instance: instance || null, owner_profile: ownerProfileOf(sch), cred_rev: m.rev || 1, cred_tag: m.password_hash + '|' + normLogin(m.username) });
  store.audit({ user_id: manager.id, role: 'manager', action: 'school_adopt', collection: 'schools', record_id: 1, after: { owner_school_id: sch.id } });
  return manager;
}

/* ردیف ۱۵۸: مشخصاتی که فرم مالک دوباره تعیین می‌کند (owner/lib/src/schools/school_registry.dart
   ownerProfileKeys). مدیر هم در «مشخصات مدرسه» اصلاحشان می‌کند؛ پس روی سرور مدرسه فقط کلیدی
   بازنویسی می‌شود که مقدارش در رجیستری مالک نسبت به آخرین دیده‌شده (bound.owner_profile) عوض شده.
   کلیدی که بار اول دیده می‌شود فقط وقتی نوشته می‌شود که مدیر هنوز مشخصات را ذخیره نکرده (profile_at)؛
   سرورِ میزبان‌شده پیش از ردیف ۱۵۸ (بدون owner_profile) بار اول فقط مقادیر را ثبت می‌کند. */
const OWNER_PROFILE_KEYS = ['level', 'type', 'school_type', 'gender', 'shift', 'landline', 'phone',
  'capabilities', 'staff_count', 'student_count'];
const SECOND_LEVEL = 'متوسطه دوم';

function ownerProfileOf(sch) {
  const out = {};
  if (!sch || typeof sch !== 'object') return out;
  const has = (k) => Object.prototype.hasOwnProperty.call(sch, k) && sch[k] !== undefined;
  const int = (v) => (Number.isInteger(v) ? v : null);
  for (const k of OWNER_PROFILE_KEYS) {
    if (!has(k)) continue;
    const v = sch[k];
    if (k === 'phone' || k === 'landline') out[k] = normDigits(v || '');
    else if (k === 'staff_count' || k === 'student_count') out[k] = int(v);
    else if (k === 'capabilities') {
      if (v && typeof v === 'object') {
        const caps = {};
        for (const c of schoolProfile.CAPS) caps[c] = v[c] === 1 || v[c] === true ? 1 : 0;
        out[k] = caps;
      }
    } else if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

const sameVal = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

/* وابستگی‌ها مثل school-profile.validateProfile: شیفت شب/هر دو ⇒ has_evening؛ مقطع غیر متوسطه دوم ⇒ بدون شاخه */
function withProfileRules(s1, patch) {
  const shift = patch.shift || (s1 && s1.shift);
  if (patch.capabilities) patch.capabilities = Object.assign({}, (s1 && s1.capabilities) || {}, patch.capabilities);
  if (shift === 'شب' || shift === 'هر دو') {
    const caps = patch.capabilities || Object.assign({}, (s1 && s1.capabilities) || {});
    if (caps.has_evening !== 1) { caps.has_evening = 1; patch.capabilities = caps; }
  }
  if (patch.level && patch.level !== SECOND_LEVEL) { patch.branches = []; patch.fields = []; }
  /* ردیف ۱۹۷ (Q07 / F32): مدرسهٔ دولتی (هر نوعی جز غیرانتفاعی) شهریهٔ اجباری ندارد */
  const st = patch.school_type || (s1 && s1.school_type) || 'governmental';
  if (!schoolFinance.TUITION_TYPES.includes(st)) {
    const caps = patch.capabilities || Object.assign({}, (s1 && s1.capabilities) || {});
    if (caps.has_tuition) { caps.has_tuition = 0; patch.capabilities = caps; }
  }
  return patch;
}

/* ورود روی سرور تازه: اگر نام کاربری و رمز با مدیر یکی از مدارس پنل مالک یکی است، همین سرور
   میزبان آن مدرسه می‌شود (فقط یک بار؛ سرور دیگری که قبلاً میزبان شده باشد رد می‌شود). */
async function adoptOnLogin(store, login, password, { needsSetup, instance, now = Date.now() } = {}) {
  if (!needsSetup) return { ok: false, error: 'not_fresh' };
  /* شکل نادرست: نه سراغ صندوقچه می‌رویم نه رمز را می‌سنجیم (همان bad_phone ورود عادی) */
  if (!loginShape(login)) return { ok: false, error: 'bad_shape' };
  const cfg = cloud(store);
  if (!cfg) return { ok: false, error: 'not_managed' };
  let reg;
  try { reg = await pullRegistry(store, cfg); } catch (e) { reg = registry(store); }
  if (!reg) return { ok: false, error: 'not_managed' };
  const sch = findManager(reg.plain, login);
  if (!sch || !sch.manager || !sch.manager.password_hash) return { ok: false, error: 'not_found' };
  if (!verifySecret(String(password || ''), sch.manager.password_hash)) return { ok: false, error: 'bad_credentials' };
  if (sch.active === false) return { ok: false, error: 'school_inactive' };
  try {
    const ack = await readEnv(cfg, cfg.prefix + DIR.ack + sch.id + '.json', K.ack);
    if (ack && !ack.invalid && ack.plain.instance && ack.plain.instance !== instance) {
      /* ردیف ۱۷۱: نشانی میزبان (فقط شناسهٔ نمونه، همان که در فهرست عمومی نشانی‌ها هست) تا برنامه خودش جابه‌جا شود */
      return { ok: false, error: 'school_hosted_elsewhere', instance: String(ack.plain.instance).slice(0, 40) };
    }
  } catch (e) { /* صندوقچه در دسترس نیست: نمی‌توانیم مطمئن شویم */ return { ok: false, error: 'registry_unreachable' }; }
  const manager = adoptSchool(store, sch, { instance });
  await writeAck(store, { instance, now, force: true }).catch(() => {});
  return { ok: true, manager };
}

/* ردیف ۱۶۴: سروری که پیش از پنل مالک راه افتاده و مدرسه‌اش را از قبل دارد (داده دارد، پس
   «تازه» نیست و adoptOnLogin اجرا نمی‌شود) با ورود مدیر به همان مدرسهٔ پنل مالک گره می‌خورد:
   نام کاربری یا همراه + رمزی که مالک داده باید با رجیستری مالک بخواند، و همراه مدیر محلی باید
   همان همراه مدیر در پنل مالک باشد. هیچ داده‌ای پاک یا جایگزین نمی‌شود؛ فقط حساب مدیر محلی
   نام کاربری/رمز پنل مالک را می‌گیرد و از این به بعد تغییرات مالک (applySchool) را دنبال می‌کند. */
/* ورودهای عادی کاربران روی سرور گره‌نخورده هر بار سراغ صندوقچه نروند */
const LINK_PULL_MS = 60_000;
let linkPulledAt = 0;
async function linkOnLogin(store, login, password, { instance, now = Date.now() } = {}) {
  if (boundOf(store)) return { ok: false, error: 'already_bound' };
  if (!loginShape(login)) return { ok: false, error: 'bad_shape' };
  const cfg = cloud(store);
  if (!cfg) return { ok: false, error: 'not_managed' };
  let reg = registry(store);
  const sch0 = reg ? findManager(reg.plain, login) : null;
  /* رجیستری محلی کهنه یا خالی ⇒ یک بار تازه می‌کنیم */
  if ((!sch0 || !sch0.manager || !verifySecret(String(password || ''), String(sch0.manager.password_hash || ''))) &&
      now - linkPulledAt > LINK_PULL_MS) {
    linkPulledAt = now;
    try { reg = await pullRegistry(store, cfg); } catch (e) { /* همان نسخهٔ محلی */ }
  }
  if (!reg) return { ok: false, error: 'not_managed' };
  const sch = findManager(reg.plain, login);
  if (!sch || !sch.manager || !sch.manager.password_hash) return { ok: false, error: 'not_found' };
  if (!verifySecret(String(password || ''), sch.manager.password_hash)) return { ok: false, error: 'bad_credentials' };
  if (sch.active === false) return { ok: false, error: 'school_inactive' };
  const phone = normDigits(sch.manager.phone || '');
  const managers = (store.all('users') || []).filter(u => u.role === 'manager');
  const local = managers.find(u => phone && normDigits(u.phone || '') === phone);
  if (!local) return { ok: false, error: 'no_local_manager' };
  try {
    const ack = await readEnv(cfg, cfg.prefix + DIR.ack + sch.id + '.json', K.ack);
    if (ack && !ack.invalid && ack.plain.instance && instance && ack.plain.instance !== instance) {
      return { ok: false, error: 'school_hosted_elsewhere', instance: String(ack.plain.instance).slice(0, 40) };
    }
  } catch (e) { return { ok: false, error: 'registry_unreachable' }; }
  const m = sch.manager;
  const username = normLogin(m.username);
  const patch = { username, password_hash: m.password_hash, phone_hash: m.password_hash, password_enc: null, active: true };
  if (!local.national_id && m.national_id) patch.national_id = normDigits(m.national_id);
  if (!local.name && m.name) patch.name = m.name;
  store.update('users', local.id, patch);
  const s1 = store.get('schools', 1);
  if (s1) store.update('schools', 1, { owner_school_id: sch.id });
  store.setMeta(META.bound, { school_id: sch.id, at: nowISO(), manager_rev: m.rev || 1, username, instance: instance || null, owner_profile: ownerProfileOf(sch), linked: true, cred_rev: m.rev || 1, cred_tag: m.password_hash + '|' + username });
  store.audit({ user_id: local.id, role: 'manager', action: 'school_link', collection: 'schools', record_id: 1, after: { owner_school_id: sch.id } });
  await writeAck(store, { instance, now, force: true }).catch(() => {});
  return { ok: true, manager: store.get('users', local.id) };
}

/* مالک رمز یا نام کاربری مدیر را عوض کرد ⇒ روی سرور میزبان اعمال شود */
function applySchool(store, sch) {
  const b = boundOf(store);
  if (!b || !sch) return false;
  const m = sch.manager || {};
  const rev = Number(m.rev || 1);
  let changed = false;
  if (rev > Number(b.manager_rev || 0) && m.password_hash) {
    const managers = (store.all('users') || []).filter(u => u.role === 'manager');
    const mgr = managers.find(u => u.username && u.username === String(b.username || '')) || managers[0];
    if (mgr) {
      store.update('users', mgr.id, { password_hash: m.password_hash, phone_hash: m.password_hash, password_enc: null, username: normLogin(m.username || mgr.username), name: m.name || mgr.name });
      store.audit({ user_id: mgr.id, role: 'manager', action: 'owner_manager_reset', collection: 'users' });
    }
    store.setMeta(META.bound, Object.assign({}, b, { manager_rev: rev, username: normLogin(m.username),
      cred_rev: rev, cred_tag: m.password_hash + '|' + normLogin(m.username || (mgr && mgr.username) || ''), cred_report: null }));
    changed = true;
  }
  const s1 = store.get('schools', 1);
  /* ردیف ۱۵۰: نام/مکان همیشه از مالک. روزهای کاری، پنجرهٔ موجه، شاخه‌ها و بوم فقط مال مدیر است.
     ردیف ۱۵۸: مشخصات فرم مالک (OWNER_PROFILE_KEYS) فقط وقتی مالک همان کلید را عوض کرده باشد. */
  if (s1 && sch.name) {
    const loc = { name: sch.name, code: sch.code || s1.code || '', province: sch.province || s1.province || '',
      county: sch.county || s1.county || '', district: sch.district != null ? sch.district : (s1.district || ''),
      area_kind: sch.area_kind || s1.area_kind || 'district', address: sch.address != null ? sch.address : (s1.address || '') };
    if (Object.keys(loc).some(k => (s1[k] || '') !== loc[k])) {
      store.update('schools', 1, Object.assign(loc, { city: loc.county }));
      changed = true;
    }
  }
  if (s1 && sch.name) {
    const nb = boundOf(store) || b;
    /* سرورِ میزبان‌شده پیش از ردیف ۱۵۸ آخرین مقادیر مالک را ندارد: آن بار فقط ثبت می‌شود، چیزی بازنویسی نمی‌شود */
    const hasSnap = !!(nb.owner_profile && typeof nb.owner_profile === 'object');
    const snap = hasSnap ? nb.owner_profile : {};
    const cur = ownerProfileOf(sch);
    const managerEdited = !!s1.profile_at;
    const s1now = store.get('schools', 1) || s1;
    const patch = {};
    for (const k of Object.keys(cur)) {
      const seen = Object.prototype.hasOwnProperty.call(snap, k);
      const ownerChanged = seen ? !sameVal(snap[k], cur[k]) : hasSnap && !managerEdited;
      if (ownerChanged && !sameVal(s1now[k], cur[k])) patch[k] = cur[k];
    }
    if (Object.keys(patch).length) {
      store.update('schools', 1, withProfileRules(s1now, patch));
      store.audit({ role: 'owner', action: 'owner_school_profile', collection: 'schools', record_id: 1, after: { keys: Object.keys(patch) } });
      changed = true;
    }
    const nextSnap = Object.assign({}, snap, cur);
    if (!sameVal(snap, nextSnap)) store.setMeta(META.bound, Object.assign({}, boundOf(store) || nb, { owner_profile: nextSnap }));
  }
  return changed;
}

/* ردیف ۲۱۸: همگام‌سازی دوسویهٔ اعتبار مدیر مدرسه.
   تا پیش از این، رمز/نام‌کاربری مدیر فقط مالک→مدرسه می‌رفت؛ مدیر اگر داخل مدرسه
   رمزش را عوض می‌کرد، پنل مالک همان رمز قدیم را نگه می‌داشت و ویرایش بعدی مالک
   بی‌سروصدا رمز تازهٔ مدیر را برمی‌گرداند. حالا سرور در هر دور، وضعیت محلی را با
   رجیستری مالک مقایسه می‌کند: برابر ⇒ همگام؛ مالک جلوتر و محلی دست‌نخورده ⇒ اعمال
   مالک (applySchool)؛ محلی عوض شده ⇒ با rev تازه در رسید گزارش می‌شود تا پنل مالک
   همان را بگیرد. برچسب cred_tag آخرین وضعیت همگام‌شده است (هش|نام‌کاربری). */
function managerUser(store, b) {
  const managers = (store.all('users') || []).filter(u => u.role === 'manager');
  return managers.find(u => u.username && u.username === String((b && b.username) || '')) || managers[0] || null;
}
function credSync(store, sch) {
  const b = boundOf(store);
  if (!b || !sch || !sch.manager) return;
  const mgr = managerUser(store, b);
  if (!mgr || !mgr.password_hash) return;
  const ownerHash = String(sch.manager.password_hash || '');
  const ownerRev = Number(sch.manager.rev || 1);
  const localTag = mgr.password_hash + '|' + (mgr.username || '');
  if (mgr.password_hash === ownerHash && String(sch.manager.username || mgr.username) === String(mgr.username)) {
    if (b.cred_tag !== localTag || Number(b.cred_rev || 0) !== ownerRev) {
      store.setMeta(META.bound, Object.assign({}, b, { cred_tag: localTag, cred_rev: ownerRev, manager_rev: ownerRev, cred_report: null }));
    }
    return;
  }
  if (b.cred_tag === localTag && ownerRev > Number(b.cred_rev || 0)) return; /* مالک عوض کرده؛ applySchool اعمال می‌کند */
  if (!b.cred_tag && ownerRev > Number(b.manager_rev || 0)) return; /* سرور قدیمی بی‌برچسب: جلوتر بودن rev مالک یعنی تغییر مالک */
  if (b.cred_tag !== localTag) {
    const newRev = Math.max(ownerRev, Number(b.cred_rev || 0), Number(b.manager_rev || 0)) + 1;
    store.setMeta(META.bound, Object.assign({}, b, {
      cred_tag: localTag, cred_rev: newRev, manager_rev: newRev,
      cred_report: { password_hash: mgr.password_hash, username: mgr.username, rev: newRev },
    }));
  }
}

/* ردیف ۲۱۹: خودترمیمی گره مدرسه. اگر school_id ذخیره‌شده روی سرور در فهرست مالک
   نباشد (مدرسه در پنل حذف و دوباره ساخته شده، یا فهرست از پشتیبان برگشته)، سرور تا
   امروز رسید را زیر شناسهٔ یتیم می‌نوشت و پنل مالک مدرسهٔ روشن را «آفلاین» می‌دید —
   چون رسید به هیچ مدرسه‌ای نمی‌چسبید. حالا با نام‌کاربری مدیر (که در فهرست یکتاست)
   مدرسهٔ درست پیدا و گره اصلاح می‌شود. */
function rebindIfOrphaned(store, reg) {
  const b = boundOf(store);
  if (!b || !reg || !Array.isArray(reg.plain.schools)) return null;
  if (reg.plain.schools.some(s => s.id === b.school_id)) return null;
  const mgr = managerUser(store, b);
  /* شناسه‌های مدیر محلی: نام‌کاربری ممکن است در فهرست مالک شمارهٔ همراه باشد و برعکس؛
     تلفن و کد ملی هم کلید تطبیق‌اند (هر سه در فهرست یکتا هستند) */
  const idents = new Set([b.username, mgr && mgr.username, mgr && mgr.phone, mgr && mgr.national_id].filter(Boolean).map(String));
  if (!idents.size) return null;
  const cand = reg.plain.schools.filter(s => {
    const m = s.manager || {};
    return idents.has(String(m.username || '')) || idents.has(String(m.phone || '')) || idents.has(String(m.national_id || ''));
  });
  if (cand.length !== 1) return null;
  const sch = cand[0];
  const rev = Number((sch.manager && sch.manager.rev) || 1);
  store.setMeta(META.bound, Object.assign({}, b, { school_id: sch.id, manager_rev: rev, cred_rev: rev, cred_tag: null, cred_report: null }));
  try { store.audit({ role: 'system', action: 'school_rebind', collection: 'schools', record_id: sch.id }); } catch (e) { /* noop */ }
  return sch;
}

async function writeAck(store, { instance, publicUrl, version, now = Date.now(), force = false } = {}) {
  const cfg = cloud(store);
  const b = boundOf(store);
  if (!cfg || !b) return false;
  const users = store.all('users') || [];
  const byRole = {};
  for (const u of users) byRole[u.role] = (byRole[u.role] || 0) + 1;
  const state = subsState(store);
  const subs = [];
  for (const [uid, rec] of Object.entries(state.users)) {
    const u = users.find(x => String(x.id) === uid);
    if (!rec.end) continue;
    const endMs = effectiveEnd(rec, now);
    const st = rec.status === 'cancelled' ? 'cancelled' : endMs > now ? rec.status || 'active' : 'expired';
    /* ردیف ۱۹۲: همهٔ اشتراک‌های کاربر برای پنل مالک (۲۰ ردیف آخر دفتر) */
    const log = Array.isArray(rec.log) ? rec.log.slice(-20) : [];
    subs.push({ uid: Number(uid), name: u ? u.name || '' : '', role: rec.role || (u && u.role) || '', status: st, plan: rec.plan || null, start: rec.start || null, end: ay.iso(endMs), log });
  }
  const mgrU = managerUser(store, b);
  const body = {
    v: 1, school_id: b.school_id, instance: instance || b.instance || null, at: new Date(now).toISOString(),
    public_url: publicUrl || null, version: version || null,
    users: { total: users.length, by_role: byRole }, subs: subs.slice(0, 2000),
    /* ردیف ۲۱۸: اعتبار فعلی مدیر روی سرور مدرسه؛ پنل مالک اگر rev جلوتر باشد می‌گیرد */
    manager: mgrU && mgrU.password_hash
      ? { username: mgrU.username || null, password_hash: mgrU.password_hash, rev: Number(b.cred_rev || b.manager_rev || 1) }
      : null,
  };
  /* ردیف ۱۹۸: رسید هر ۶۰ ثانیه بی‌شرط نوشته می‌شد (صندوقچهٔ نسخه‌بندی‌شده ⇒ ۲۱هزار نسخه).
     حالا فقط وقتی محتوا عوض شده یا «زنده بودن» باید تازه شود (هر ACK_REFRESH_MS). */
  const key = cfg.prefix + DIR.ack + b.school_id + '.json';
  const h = crypto.createHash('sha256').update(String(cfg.bucket || '') + '|' + key + '|' + JSON.stringify(Object.assign({}, body, { at: null }))).digest('hex');
  let last = null;
  try { last = store.getMeta(META.ackLast, null); if (typeof last === 'string') last = JSON.parse(last); } catch (e) { last = null; }
  if (!force && last && last.h === h && Number.isFinite(last.at) && now - last.at >= 0 && now - last.at < ACK_REFRESH_MS) return false;
  await writeEnv(cfg, key, K.ack, now, body);
  try { store.setMeta(META.ackLast, { h, at: now }); } catch (e) { /* noop */ }
  return true;
}

/* ── درخواست ثبت‌نام مدرسهٔ جدید (عمومی، بدون نشست) ─────────────── */
const newReqId = (now) => String(now).padStart(13, '0') + '-' + crypto.randomBytes(8).toString('hex');
function validRequest(b) {
  const t = (v, a, z) => { const s = String(v == null ? '' : v).trim(); return s.length >= a && s.length <= z ? s : null; };
  const n = (v, z) => {
    const d = String(v == null ? '' : v).trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660));
    if (!/^[0-9]{1,9}$/.test(d)) return null;
    const x = Number(d);
    return x <= z ? x : null;
  };
  const out = {
    school_name: t(b.school_name, 2, 120),
    level: LEVELS.includes(String(b.level || '')) ? String(b.level) : null,
    province: t(b.province, 2, 40),
    county: t(b.county, 2, 60),
    village: t(b.village == null ? '' : b.village, 0, 60),
    phone: /^0\d{10}$/.test(normDigits(b.phone)) ? normDigits(b.phone) : null,
    staff_count: n(b.staff_count, 10000),
    student_count: n(b.student_count, Infinity),   /* ردیف ۱۶۶: تعداد دانش‌آموزان سقف ندارد */
    manager_name: t(b.manager_name, 3, 80),
    username: USERNAME_RE.test(normLogin(b.username)) ? normLogin(b.username) : null,
  };
  for (const [k, v] of Object.entries(out)) if (v === null) return { error: 'bad_' + k };
  if (String(b.password || '').length < 6) return { error: 'bad_password' };
  return { value: out };
}

async function register(store, body, { now = Date.now(), instance, publicUrl, hash } = {}) {
  const idem = idemKeyOf(body && body.idempotency_key);
  if (idem === null) return { ok: false, error: 'bad_idempotency_key' };
  return inflightOnce(idem ? 'reg:' + idemHash(idem) : '', async () => {
    const hit = idemLookup(store, idem);
    if (hit) return Object.assign({}, hit, { replayed: true, idempotency_key: idem });
    const v = validRequest(body || {});
    if (v.error) return { ok: false, error: v.error };
    const cfg = cloud(store);
    if (!cfg) return { ok: false, error: 'not_connected' };
    let reg = null;
    try { reg = await pullRegistry(store, cfg); } catch (e) { reg = registry(store); }
    if (reg && findManager(reg.plain, v.value.username)) return { ok: false, error: 'username_taken' };
    const id = newReqId(now);
    const token = crypto.randomBytes(16).toString('hex');
    const dh = String(body.device_hash || '').toLowerCase();
    const plain = Object.assign({ v: 1, id, at: new Date(now).toISOString() }, v.value, {
      password_hash: hash(String(body.password)),
      device: DEV_RE.test(dh) ? trialKey(dh) : null,
      server: { instance: instance || null, public_url: publicUrl || null },
    });
    try { await writeEnv(cfg, cfg.prefix + DIR.req + id + '.json', K.request, now, plain); } catch (e) { return { ok: false, error: 'registry_unreachable' }; }
    const mine = store.getMeta(META.mine, {}) || {};
    mine[id] = crypto.createHash('sha256').update(token).digest('hex');
    store.setMeta(META.mine, mine);
    store.audit({ role: 'system', action: 'school_register_request', collection: 'schools', after: { id, school: v.value.school_name } });
    const out = { ok: true, id, token, status: 'pending' };
    idemRemember(store, idem, out);
    return out;
  });
}

/* ── ردیف ۲۲۸: درخواست «از سایت» (فرم عمومی؛ بدون نام کاربری/رمز) ────────────
   تفاوت با register: بدون username/password و با فیلدهای school_type/description؛
   زمان تأیید، پنل مالک نام کاربری/رمز مدیر را خودش می‌سازد (needs_credentials). */
const PROFILE_TYPES = (() => { try { return require('./school-profile').SCHOOL_TYPES; } catch (e) { return ['governmental']; } })();
function validPublicRequest(b) {
  const t = (v, a, z) => { const s0 = String(v == null ? '' : v).trim(); return s0.length >= a && s0.length <= z ? s0 : null; };
  const n = (v, z) => {
    const d = String(v == null ? '' : v).trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660));
    if (!/^[0-9]{1,9}$/.test(d)) return null;
    const x = Number(d);
    return x <= z ? x : null;
  };
  const out = {
    school_name: t(b.school_name, 2, 120),
    level: LEVELS.includes(String(b.level || '')) ? String(b.level) : null,
    province: t(b.province, 2, 40),
    county: t(b.county, 2, 60),
    village: t(b.village == null ? '' : b.village, 0, 60),
    phone: /^0\d{10}$/.test(normDigits(b.phone)) ? normDigits(b.phone) : null,
    staff_count: n(b.staff_count, 10000),
    student_count: n(b.student_count, Infinity),
    manager_name: t(b.manager_name, 3, 80),
    school_type: PROFILE_TYPES.includes(String(b.school_type || '')) ? String(b.school_type) : 'governmental',
    description: t(b.description == null ? '' : b.description, 0, 500),
    username: null,
  };
  for (const [k, v] of Object.entries(out)) {
    if (k === 'username' || k === 'description') continue;
    if (v === null) return { error: 'bad_' + k };
  }
  return { value: out };
}

/* ردیف ۲۲۸: فرم عمومی سایت ⇒ همان صندوقچهٔ «درخواست‌های ثبت‌نام» پنل مالک، با مهر from='website'.
   اگر صفحهٔ تله (honeypot=website) پر شده باشد ⇒ بدون خطا ولی بدون نوشتن (ربات‌ها جوابی نمی‌گیرند).
   ناردسترسی دیتابیس ⇒ not_connected (سایت «بعداً دوباره تلاش کنید» نشان می‌دهد). */
async function registerPublic(store, body, { now = Date.now(), instance, publicUrl } = {}) {
  if (body && String(body.website || '').trim()) {
    return { ok: true, id: null, status: 'pending', ignored: true };   /* ردیف ۲۲۸: تلهٔ ربات */
  }
  const idem = idemKeyOf(body && body.idempotency_key);
  if (idem === null) return { ok: false, error: 'bad_idempotency_key' };
  return inflightOnce(idem ? 'regp:' + idemHash(idem) : '', async () => {
    const hit = idemLookup(store, idem);
    if (hit) return Object.assign({}, hit, { replayed: true, idempotency_key: idem });
    const v = validPublicRequest(body || {});
    if (v.error) return { ok: false, error: v.error };
    const cfg = cloud(store);
    if (!cfg) return { ok: false, error: 'not_connected' };
    const id = newReqId(now);
    const plain = Object.assign({ v: 1, id, at: new Date(now).toISOString() }, v.value, {
      from: 'website',
      needs_credentials: true,
      server: { instance: instance || null, public_url: publicUrl || null },
    });
    try { await writeEnv(cfg, cfg.prefix + DIR.req + id + '.json', K.request, now, plain); } catch (e) { return { ok: false, error: 'registry_unreachable' }; }
    store.audit({ role: 'system', action: 'school_register_public_request', collection: 'schools', after: { id, school: v.value.school_name, from: 'website' } });
    /* بی‌رمز: هیچ توکنی هم بیرون نمی‌رود؛ نتیجه را مالک پس از بررسی با مدرسه هماهنگ می‌کند */
    const out = { ok: true, id, status: 'pending' };
    idemRemember(store, idem, out);
    return out;
  });
}

async function requestStatus(store, id, token) {
  if (!ID_RE.test(String(id || ''))) return { ok: false, error: 'bad_id' };
  const mine = store.getMeta(META.mine, {}) || {};
  const h = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  if (!mine[id] || mine[id] !== h) return { ok: false, error: 'not_found' };
  const cfg = cloud(store);
  let reg = registry(store);
  if (cfg) { try { reg = await pullRegistry(store, cfg); } catch (e) { /* از نسخهٔ ذخیره */ } }
  const plain = reg ? reg.plain : { schools: [] };
  const sch = (plain.schools || []).find(s => s.request_id === id);
  if (sch) return { ok: true, status: sch.active === false ? 'inactive' : 'approved', school: sch.name, username: (sch.manager || {}).username || null };
  const rj = (Array.isArray(plain.rejected) ? plain.rejected : []).find(x => x && x.id === id);
  if (rj) return { ok: true, status: 'rejected', reason: rj.reason || '' };
  return { ok: true, status: 'pending' };
}

/* ── دور تناوبی ─────────────────────────────────────────────────────── */
async function poll(store, { instance, publicUrl, version, now = Date.now() } = {}) {
  const cfg = cloud(store);
  if (!cfg) return { ok: false, error: 'not_configured' };
  const reg = await pullRegistry(store, cfg);
  if (!reg) return { ok: true, managed: false };
  rebindIfOrphaned(store, reg);
  const sch = schoolOf(store);
  /* ردیف ۲۱۸: اول تغییر محلی مدیر ثبت شود تا اعمال مالک روی آن را ننویسد؛
     اگر فقط مالک عوض کرده باشد credSync دست نمی‌زند و applySchool اعمال می‌کند */
  credSync(store, sch);
  if (sch) applySchool(store, sch);
  const a = applyOwner(store, reg.plain, { now });
  /* ردیف ۱۴۹: وضعیت نهایی پرداخت‌های تصمیم‌گرفته به پنل مالک برمی‌گردد (پیگیری پرداخت‌ها) */
  for (const pid of a.touched || []) {
    const row = subsState(store).payments.find(x => x.id === pid);
    if (row) await reportPayment(store, row);
  }
  const resent = boundOf(store) ? await resendUnreported(store) : 0;
  if (boundOf(store)) await writeAck(store, { instance, publicUrl, version, now });
  return { ok: true, managed: true, bound: !!boundOf(store), applied: a.applied, resent };
}

let timer = null;
function start(store, { everyMs = INTERVAL_MS, instance = () => null, publicUrl = () => null, version = () => null, log = (m) => console.log(m) } = {}) {
  if (timer) return;
  const tick = async () => {
    try { await poll(store, { instance: instance(), publicUrl: publicUrl(), version: version() }); } catch (e) { /* دفعهٔ بعد */ }
  };
  setTimeout(tick, 5_000).unref();
  timer = setInterval(tick, everyMs);
  timer.unref();
  log('[schools] پیروی از فهرست مدارس و اشتراک پنل مالک روشن شد');
}
function stop() { if (timer) clearInterval(timer); timer = null; }

/* صفحهٔ کوچک بازگشت از درگاه (بدون اسکریپت) */
function callbackPage(r) {
  const ok = r && r.status === 'paid';
  const pend = r && r.status === 'pending';
  const title = ok ? 'پرداخت موفق بود' : pend ? 'پرداخت ثبت شد و پس از تأیید فعال می‌شود' : 'پرداخت انجام نشد';
  const id = r && r.payment ? r.payment.id : '';
  return '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>پایش</title><body style="font-family:Tahoma,sans-serif;text-align:center;padding:40px">' +
    '<h2>' + title + '</h2>' + (id ? '<p>کد پیگیری: <b dir="ltr">' + id + '</b></p>' : '') +
    '<p>به برنامهٔ پایش برگردید و «بررسی دوباره» را بزنید.</p></body></html>';
}

module.exports = {
  K, DIR, SALT: SALT.toString('utf8'), PLANS, ROLES, OFFERED, DEFAULTS, plansFor, effectiveEnd, LEVELS, USERNAME_RE,
  FREE_CORE, FREE_CORE_READ, FREE_CORE_WRITE, freeCoreOf,
  RegistryError, seal, open, keyFor, readEnv, writeEnv, trialKey, settingsOf, verifyOk, fill,
  cloud, registry, boundOf, schoolOf, gate, history, startTrial, startPayment, submitReceipt, callback, callbackPage,
  applyOwner, applySchool, adoptOnLogin, linkOnLogin, adoptSchool, ownerProfileOf, OWNER_PROFILE_KEYS, findManager, loginShape, register, registerPublic, validRequest, validPublicRequest, requestStatus,
  pullRegistry, writeAck, poll, start, stop, subsState, markPaid, reportPayment, resendUnreported, normRef,
  INTERVAL_MS, ACK_REFRESH_MS, credSync, managerUser, rebindIfOrphaned,
};
