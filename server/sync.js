'use strict';
/* ───────────────────────────────────────────────────────────────────
   همگام‌سازی — همان قرارداد پایش اصلی (ساده‌شده و تک‌مدرسه‌ای)
   Pull : دلتا بر اساس updated_at + tombstone + server_time
   Push : صف عملیات با idempotency، OCC (base_version) و gate نقش/اسکوپ
   ─────────────────────────────────────────────────────────────────── */
const crypto = require('node:crypto');
const { nowISO, normalizeMobile } = require('./util');
const policy = require('./policy');
const roster = require('./roster');
const tenantCtx = require('./tenant-context');
const auth = require('./auth');
const convergence = require('./convergence');

const ROW_LIMIT = 3000;          /* سقف ردیف هر کالکشن در هر درخواست */
const MAX_OPS = 200;             /* سقف عملیات هر push (هم‌راستا با کلاینت) */
const EPOCH = '1970-01-01T00:00:00.000Z';
const SCHEMA_VERSION = 1;        /* نسخهٔ قرارداد Sync v1 */

function cursorId(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const DEFAULT_COLLECTIONS = [
  'schools', 'school_years', 'users', 'classes', 'subjects', 'lookups', 'schedule', 'bell_schedules',
  'substitutions', 'attendance', 'grades', 'announcements', 'leaves', 'parent_links', 'internships',
  'staff_attendance', 'staff_posts', 'discipline', 'homework', 'exams', 'calendar', 'import_issues',
  /* ردیف ۱۹۷ (Q06): دفتر مراجعین؛ و صف ارجاع که مشاور بی‌آن روی همگام‌سازی محلی خالی می‌دید */
  'visitors', 'counselor_refs',
  /* ردیف ۱۹۷ (Q07): کمک داوطلبانه و هیئت امنا */
  'contributions', 'trustees',
  /* ردیف ۱۹۷ (Q12 / F27، F29): یادداشت/جلسه‌های مشاور (پیش از این روی همگام‌سازی محلی نمی‌آمد) و پیام/نوبت ولی */
  'counselor_notes', 'parent_msgs',
  /* ردیف ۲۲۲ (دفتر هزینه) و ۲۲۵ (تاریخچهٔ پیامک): بی‌آن‌ها همگام‌سازی هیچ‌وقت این ردیف‌ها را
     نمی‌آورد و «دفتر هزینه» روی دستگاه دوم و پنل پیامک روی دستگاه بعدی خالی می‌ماند.
     ولی فقط ردیف‌های فرزند خودش (policy.rowInScope)، تاریخچه فقط برای مدیر. */
  'fee_items', 'fee_assignments', 'fee_payments', 'sms_log',
];

/* شمارهٔ همراه: ارقام فارسی/عربی به لاتین، و اگر اکسل صفرِ اول را
   خورده باشد خودکار ۱۱ رقمی می‌شود (9123456789 ⇒ 09123456789). */
function normalizePhone(v) {
  return normalizeMobile(v) || String(v == null ? '' : v)
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/\D/g, '');
}

/* ── ردیف ۲۱۳: اسکوپ عضویت‌محور و تغییر فهرست ─────────────────────────
   چرا: pull فقط ردیف‌های «تغییرکرده» را می‌فرستد. وقتی عضویت عوض می‌شود
   (دبیر تازه به گروهی منصوب می‌شود، دانش‌آموز از گروهی می‌رود)، ردیف
   دانش‌آموزان ممکن است قدیمی‌تر از مکان‌نمای همان دستگاه باشد و هرگز نرسد
   (فهرست خالی می‌ماند)؛ برعکسش هم ردیفِ کسی که دیگر در اسکوپ نیست در نسخهٔ
   محلی می‌ماند. پس:
     ۱) هر pull بلوک `scope` را می‌آورد: کلاس‌ها/دانش‌آموزان/«پایه + رشته»ها
        با یک نسخهٔ کوتاه. تغییر نسخه = عضویت عوض شده.
     ۲) ردیف‌های users و classes درون اسکوپ همیشه (و برای دستگاهِ شناخته‌شده
        با `scope_version` متفاوت، برنامه هم) دوباره فرستاده می‌شوند —
        idempotent و کران‌دار به اندازهٔ فهرست همان کاربر.
   مجوز تغییر نمی‌کند: هر ردیف پیش از فرستادن از همان `rowInScope` می‌گذرد و
   `users` همان allowlist همیشگی را دارد؛ مدیر (`all`) هیچ ردیف اضافه‌ای
   نمی‌گیرد (دلتا برایش کامل است). */
const scopeInfo = (scope) => roster.scopeSummary(scope);

/* ردیف‌هایی که به‌خاطر عضویت (نه تغییر) هم فرستاده می‌شوند */
const ROSTER_COLLECTIONS = ['users', 'classes'];
const SCOPE_CHANGE_COLLECTIONS = ['schedule'];
/* کالکشن‌هایی که ردیفشان به یک دانش‌آموز بسته است (ایندکس ref2 = student_id) */
const STUDENT_REF_COLLECTIONS = ['attendance', 'grades', 'leaves', 'internships', 'parent_links'];
/* ترتیب پیمایش برای حذف‌های عضویتی (کالکشن‌های بی‌ایندکس، آخر) */
const SCOPE_PRUNE_SCAN = ['discipline'];

function appendScopeRows(store, actor, scope, list, collections, names) {
  const grantedUsers = !!(scope.grantRead && scope.grantRead.has('users'));
  for (const name of names) {
    if (!list.includes(name)) continue;
    if (name === 'users' && grantedUsers) continue;   /* نواحی تمام‌مدرسه‌ای: دلتا کامل است */
    if (scope.grantRead && scope.grantRead.has(name)) continue; /* تیک «کل مدرسه»: دلتا کامل است */
    if (!policy.collectionAllowed(name)) continue;
    if (!policy.canReadFor(Object.assign({}, actor.user, { role: actor.role }), name)) continue;
    const out = collections[name] || [];
    if (out.length >= ROW_LIMIT) continue;
    const have = new Set(out.map(r => Number(r.id)));
    const extra = [];
    for (const row of store.all(name)) {
      const id = Number(row.id);
      if (have.has(id)) continue;
      if (!policy.rowInScope(scope, name, row)) continue;
      /* همان قاعدهٔ دلتا: users غیرمدیر فقط allowlist (هویتی فقط ردیف خودش) */
      const data = name === 'users' && actor.role !== 'manager'
        ? policy.scrubUserFor({ id: scope.selfId }, Object.assign({}, row))
        : Object.assign({}, row);
      extra.push(data);
      if (out.length + extra.length >= ROW_LIMIT) break;
    }
    if (extra.length) collections[name] = out.concat(extra);
  }
}

/* ── ردیف ۲۱۳: برداشتن ردیف‌هایی که از اسکوپ بیرون رفتند ───────────────
   وقتی دانش‌آموزی از کلاس/گروه یک دبیر بیرون می‌رود (یا پیوند ولی حذف
   می‌شود)، هیچ ردیفی «تغییر» نکرده تا به دستگاه برسد؛ نسخهٔ محلی فهرست
   کهنه را نگه می‌داشت. سرور اسکوپِ همان دستگاه را در متادیتا نگه می‌دارد و
   در اولین pull پس از تغییر، ردیف‌های بیرون‌رفته را در همان `deleted`
   قرارداد می‌فرستد (کلاینت فقط از نسخهٔ محلی برمی‌دارد؛ حذف سمت سرور
   نیست). فقط ردیف‌هایی که دیگر واقعاً در اسکوپ نیستند و نقش حق خواندنشان
   را دارد. */
const SCOPE_SNAP_PREFIX = 'scope:snap:';
function scopeSnapshotOf(store, deviceId) {
  if (!deviceId) return null;
  const v = store.getMeta(SCOPE_SNAP_PREFIX + String(deviceId), null);
  return v && typeof v === 'object' && v.version ? v : null;
}
function saveScopeSnapshot(store, deviceId, info) {
  if (!deviceId) return;
  store.setMeta(SCOPE_SNAP_PREFIX + String(deviceId), {
    version: info.version,
    student_ids: info.student_ids,
    class_ids: info.class_ids,
    at: nowISO(),
  });
}
function scopeRemovals(store, actor, scope, info, prev, existing) {
  const out = [];
  if (!prev || prev.version === info.version) return out;
  const canRead = (name) => policy.collectionAllowed(name) &&
    policy.canReadFor(Object.assign({}, actor.user, { role: actor.role }), name);
  const seen = new Set((existing || []).map(d => String(d.collection) + ':' + Number(d.id)));
  const push = (collection, id) => {
    const key = collection + ':' + Number(id);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ collection, id: Number(id), at: nowISO() });
  };
  const curStudents = new Set((info.student_ids || []).map(Number));
  const curClasses = new Set((info.class_ids || []).map(Number));
  const goneStudents = (prev.student_ids || []).map(Number).filter(id => id > 0 && !curStudents.has(id));
  const goneClasses = (prev.class_ids || []).map(Number).filter(id => id > 0 && !curClasses.has(id));

  if (goneStudents.length) {
    if (canRead('users')) {
      for (const sid of goneStudents) {
        /* ردیف حذف‌شده هم برداشته می‌شود: نسخهٔ محلی دستگاه آن را دارد
           (tombstone حذف‌شده برای اسکوپِ تنگ‌شده دیگر نمی‌رسد). */
        const row = store.get('users', sid);
        if (!row || !policy.rowInScope(scope, 'users', row)) push('users', sid);
      }
    }
    for (const name of STUDENT_REF_COLLECTIONS) {
      if (!canRead(name)) continue;
      for (const sid of goneStudents) {
        for (const row of store.byRef(name, 'ref2', sid)) {
          if (!policy.rowInScope(scope, name, row)) push(name, row.id);
        }
      }
    }
    for (const name of SCOPE_PRUNE_SCAN) {
      if (!canRead(name)) continue;
      const gone = new Set(goneStudents);
      for (const row of store.all(name)) {
        if (gone.has(Number(row.student_id)) && !policy.rowInScope(scope, name, row)) push(name, row.id);
      }
    }
  }
  if (goneClasses.length) {
    if (canRead('classes')) {
      for (const cid of goneClasses) {
        const row = store.get('classes', cid);
        if (!row || !policy.rowInScope(scope, 'classes', row)) push('classes', cid);
      }
    }
    for (const name of ['schedule', 'attendance', 'grades']) {
      if (!canRead(name)) continue;
      for (const cid of goneClasses) {
        for (const row of store.byRef(name, 'ref1', cid)) {
          if (!policy.rowInScope(scope, name, row)) push(name, row.id);
        }
      }
    }
  }
  return out;
}


function pull(store, actor, params) {
  /* قرارداد Sync v1: نامِ رسمی AC «since_seq» است؛ «since» هم نام قدیمی و
     سازگار است. مقدار ISO-8601 پذیرفته می‌شود؛ مقدار نامعتبر ⇒ از ابتدا. */
  const sinceRaw = String(params.since || params.since_seq || EPOCH);
  const since = Number.isFinite(Date.parse(sinceRaw)) ? sinceRaw : EPOCH;
  const sinceId = cursorId(params.since_id);
  const requested = String(params.collections || '').split(',').map(s => s.trim()).filter(Boolean);
  const list = requested.length ? requested : DEFAULT_COLLECTIONS;
  const scope = policy.buildScope(store, actor.user);
  /* ردیف ۱۹۷ (Q06): نگهبانِ «درِ مدرسه» از مرخصی فقط زمان و وضعیت را می‌گیرد */
  const gateLeaves = actor.role !== 'manager' && policy.gateLeavesOnly(Object.assign({}, actor.user, { role: actor.role }));
  const collections = {};
  const deleted = [];
  let more = false;
  let nextSince = null;
  let nextId = null;
  const info = scopeInfo(scope);
  const deviceId = actor.device ? actor.device.id : null;
  const prev = scope.all ? null : scopeSnapshotOf(store, deviceId);

  /* ردیف ۲۲۸ (بازبینی عملکرد §۶): میان‌بُر ایمنِ پاسخِ بی‌تغییر — پیش از
     حلقهٔ مجموعه‌ها. وقتی
     (۱) در هیچ‌یک از مجموعه‌های مجازِ این درخواست، ردیف زنده یا tombstone
     پس از مکان‌نما نیست (یک کوئری EXISTS به‌جای N خواندن changedSince)،
     (۲) اسکوپ پایدار است — برای غیرمدیر یعنی دستگاه «نسخهٔ اسکوپ» فرستاده و
     با نسخهٔ جاری برابر است و (برای عکسِ موجود) عکس هم همان نسخه است —
     پاسخ دقیقاً همان پاسخِ خالیِ قطعیِ مسیر کامل است: همان seed ETag، همان
     ساختار. پس همان پاسخ بدون کار ردیف‌به‌ردیف ساخته می‌شود — ETag برابر
     می‌ماند و ۳۰۴ سمت کلاینت دست‌نخورده است.
     (اصلاح بازبینی مستقل: پایداریِ بدون پارامتر حذف شد — دستگاهی که عکسِ
     هم‌نسخه دارد ولی scope_version نمی‌فرستد باید مسیر کامل برود تا
     ارسال دوبارهٔ رُسترِ خود-ترمیمِ مسیر کند از دست نرود؛ درخواست‌های با
     نام تکراری هم با Set یکسان‌سازی شدند تا کش گزاره آلوده نشود.) */
  const permitted = [];
  const seenReq = new Set();
  for (const name of list) {
    if (seenReq.has(name)) continue;
    seenReq.add(name);
    if (policy.collectionAllowed(name) && policy.canReadFor(Object.assign({}, actor.user, { role: actor.role }), name)) permitted.push(name);
  }
  const scopeStable = scope.all || (params.scope_version != null && String(params.scope_version) === info.version && (!prev || prev.version === info.version));
  if (!permitted.length || (scopeStable && !store.hasChangesBeyond(permitted, since, sinceId))) {
    /* عکسِ قبلیِ نبودِ اسکوپ فقط برای ذخیره لازم است؛ در مسیر سریع هم ذخیره می‌شود */
    if (!scope.all && !prev) saveScopeSnapshot(store, deviceId, info);
    const etagSeedEmpty = JSON.stringify({ s: since, i: sinceId, m: false, ns: null, ni: null, c: {}, d: [], sv: info.version });
    const etagEmpty = 'W/"' + crypto.createHash('sha1').update(etagSeedEmpty).digest('base64url').slice(0, 22) + '"';
    return {
      ok: true,
      schema_version: SCHEMA_VERSION,
      server_time: nowISO(),
      etag: etagEmpty,
      since,
      since_id: sinceId,
      next_since: null,
      next_id: null,
      more: false,
      limits: { row_limit: ROW_LIMIT, max_ops: MAX_OPS },
      scope: info,
      collections: {},
      deleted: [],
    };
  }

  for (const name of list) {
    /* ردیف ۱۹۴: نقش + تیک‌های دسترسیِ خودِ کاربر */
    if (!policy.collectionAllowed(name) || !policy.canReadFor(Object.assign({}, actor.user, { role: actor.role }), name)) continue;
    const rows = store.changedSince(name, since, ROW_LIMIT + 1, sinceId);
    const truncated = rows.length > ROW_LIMIT;
    const slice = truncated ? rows.slice(0, ROW_LIMIT) : rows;
    const out = [];
    for (const r of slice) {
      let data;
      try { data = JSON.parse(r.data); } catch (e) { continue; }
      if (r.deleted_at) {
        if (policy.rowInScope(scope, name, data)) deleted.push({ collection: name, id: r.id, at: r.updated_at });
        continue;
      }
      if (!policy.rowInScope(scope, name, data)) continue;
      data._version = r.version;
      /* ردیف ۵۷: رمزها فقط برای مدیر می‌آیند؛ برای بقیهٔ نقش‌ها فقط
         فیلدهای مجاز (allowlist) می‌آیند — نه «حذفِ فهرست سیاه».
         password_enc (رمز پلمپ‌شدهٔ قابل‌بازخوانی) هم همین‌جا بسته شد.
         مرحلهٔ دوم (P0): فیلدهای هویتی (کد ملی، شناسنامه، شماره،
         نشانی) در ردیفِ دیگران حذف می‌شوند؛ فقط ردیفِ خودِ کاربر
         (self) آنها را نگه می‌دارد — دادهٔ خودش نشت نیست. */
      if (name === 'users' && actor.role !== 'manager') {
        data = policy.scrubUserFor({ id: scope.selfId }, data);
      }
      if (name === 'leaves' && gateLeaves) data = policy.leaveForGate(data);
      out.push(data);
    }
    if (out.length || truncated) collections[name] = out;
    if (truncated) {
      more = true;
      /* مکان‌نمای مشترک: کوچک‌ترین جفت (updated_at, id) بین کالکشن‌های بریده‌شده */
      const last = slice[slice.length - 1];
      const at = last.updated_at;
      const atId = Number(last.id);
      if (nextSince == null || at < nextSince || (at === nextSince && atId < nextId)) { nextSince = at; nextId = atId; }
    }
  }

  /* ردیف ۲۱۳: عضویت فهرست (نه فقط تغییر ردیف) — بلوک scope، فرستادن دوبارهٔ
     ردیف‌های users/classes درون اسکوپ (و در تغییر اسکوپ، برنامه)، و برداشتن
     ردیف‌هایی که از اسکوپ بیرون رفتند (همان `deleted` قرارداد).
     (info/deviceId/prev پیش از میان‌بُر ردیف ۲۲۸ محاسبه شده‌اند.) */
  if (!scope.all) {
    const known = params.scope_version == null ? null : String(params.scope_version);
    const changed = known !== null && known !== info.version;
    if (prev && prev.version !== info.version) {
      for (const row of scopeRemovals(store, actor, scope, info, prev, deleted)) deleted.push(row);
    }
    /* دستگاهِ ناشناخته (نسخه نمی‌فرستد) یا نسخهٔ کهنه ⇒ فهرست کامل؛ نسخهٔ برابر ⇒
       ردیف تکراری نمی‌فرستیم (همان چیزی که دستگاه دارد). */
    if (known === null || changed) appendScopeRows(store, actor, scope, list, collections, ROSTER_COLLECTIONS);
    if (changed) appendScopeRows(store, actor, scope, list, collections, SCOPE_CHANGE_COLLECTIONS);
    if (!prev || prev.version !== info.version) saveScopeSnapshot(store, deviceId, info);
  }

  /* ردیف ۴۲ — ETag: اثر انگشت پایدارِ همین پاسخ. درخواست تکراری با همان
     مکان‌نما و همان If-None-Match ⇒ 304 بدون بدنه (صفر بایت داده). */
  const etagSeed = JSON.stringify({ s: since, i: sinceId, m: more, ns: nextSince, ni: nextId, c: collections, d: deleted, sv: info.version });
  const etag = 'W/"' + crypto.createHash('sha1').update(etagSeed).digest('base64url').slice(0, 22) + '"';

  return {
    ok: true,
    schema_version: SCHEMA_VERSION,
    server_time: nowISO(),
    etag,
    since,
    since_id: sinceId,
    next_since: more ? nextSince : null,
    next_id: more ? nextId : null,
    more,
    limits: { row_limit: ROW_LIMIT, max_ops: MAX_OPS },
    /* ردیف ۲۱۳: عضویت مؤثر همین کاربر (کلاس‌ها/دانش‌آموزان/پایه+رشته) + نسخه */
    scope: info,
    collections,
    deleted,
  };
}

/* D‑28 + ردیف ۴۱: هر تعارض با «فیلدهای متعارض» و قاعدهٔ دامنه‌ای که
   تصمیم را گرفته ثبت می‌شود تا تصمیم‌گیرنده دقیقاً بداند چه چیزی
   متعارض است — و هر دو نسخه در همان ردیف می‌مانند. */
function openConflict(store, actor, ctx, info) {
  const meta = convergence.describe({
    collection: info.collection,
    kind: info.kind,
    fields: info.fields,
    rule: convergence.ruleOf(info.collection),
  });
  return store.insert('conflicts', {
    kind: meta.kind, status: 'needs_review', decided_by: null, decided_at: null,
    collection: info.collection, record_id: info.record_id,
    local: info.local || {}, server: info.server || null,
    fields: meta.fields, policy: meta.policy,
    base_version: info.base_version == null ? null : Number(info.base_version),
    reported_by: actor && actor.user ? actor.user.id : null,
    device_id: ctx.device_id || null, created_at: nowISO(),
  });
}

/* D‑28: حل تعارض فقط با نقش مجاز و با ثبت هویت تصمیم‌گیرنده. */
function resolveConflict(store, actor, id, decision, ctx = {}) {
  return store.withWriteTx(() => resolveConflictTx(store, actor, id, decision, ctx));
}
function resolveConflictTx(store, actor, id, decision, ctx) {
  const rec = store.get('conflicts', id);
  if (!rec) return { ok: false, error: 'not_found' };
  if (rec.status !== 'needs_review') return { ok: false, error: 'already_resolved' };
  if (!actor || actor.role !== 'manager') return { ok: false, error: 'forbidden' };
  if (decision !== 'local' && decision !== 'server') return { ok: false, error: 'bad_decision' };
  if (!policy.collectionAllowed(rec.collection) || !policy.canWrite(actor.role, rec.collection)) {
    return { ok: false, error: 'forbidden' };
  }
  let appliedTo = null;
  if (decision === 'local') {
    const data = Object.assign({}, rec.local || {});
    delete data._version;
    const cur = rec.record_id != null ? store.get(rec.collection, rec.record_id) : null;
    /* ردیف ۱۹۷: انتخاب «نسخهٔ دستگاه» هم قاعدهٔ نقش را دور نمی‌زند */
    if (cur && rec.collection === 'users' && data.role !== undefined && String(data.role) !== String(cur.role)) {
      const EXEC = ['manager', 'vice', 'counselor', 'staff', 'office', 'guard'];
      const lastManager = cur.role === 'manager' && !store.all('users').some(x =>
        Number(x.id) !== Number(cur.id) && x.role === 'manager' && x.active !== false);
      if (!EXEC.includes(String(cur.role)) || !EXEC.includes(String(data.role)) || lastManager) {
        return { ok: false, error: 'role_change_denied' };
      }
    }
    if (cur) appliedTo = store.update(rec.collection, cur.id, data);
    else appliedTo = store.insert(rec.collection, data, { id: rec.record_id != null ? rec.record_id : undefined });
  }
  const done = store.update('conflicts', rec.id, {
    status: 'resolved', decision, decided_by: actor.user.id,
    decided_role: actor.role, decided_at: nowISO(), device_id: ctx.device_id || null,
  });
  store.audit({
    user_id: actor.user.id, role: actor.role, device_id: ctx.device_id || null,
    collection: rec.collection, record_id: rec.record_id, action: 'conflict_resolve',
    before: { conflict: rec.id, decision: null }, after: { conflict: rec.id, decision }, ip: ctx.ip,
  });
  return { ok: true, conflict: done, record: appliedTo };
}

function noteRejected(store, actor, ctx, info) {
  return store.insert('conflicts', {
    kind: 'rejected', status: 'needs_review', decision: null, decided_by: null, decided_at: null,
    collection: info.collection, record_id: info.record_id == null ? null : Number(info.record_id),
    local: info.local || {}, server: info.server || null, reason: info.reason,
    reported_by: actor && actor.user ? actor.user.id : null,
    device_id: ctx.device_id || null, created_at: nowISO(),
  });
}

/* درخواست تکراری با همان idempotency_key ⇒ همان پاسخ قبلی برمی‌گردد و هیچ
   عملیاتی دوباره اعمال نمی‌شود (idempotency در سطح درخواست، قرارداد §۵). */
const IDEM_MAX = 120;            /* سقف طول کلید */
const IDEM_KEEP = 500;           /* سقف تعداد کلیدهای نگه‌داری‌شده */

function idemIndex(store) {
  const l = store.getMeta('idem:index', []);
  return Array.isArray(l) ? l : [];
}
function idemRemember(store, key, response, fingerprint) {
  store.setMeta('idem:' + key, { at: nowISO(), fingerprint, permission_revision: store.permissionRevision(), response });
  const list = idemIndex(store).filter(e => e && e.k !== key);
  list.push({ k: key, at: nowISO() });
  while (list.length > IDEM_KEEP) {
    const drop = list.shift();
    store._p('DELETE FROM meta WHERE key=?').run('idem:' + drop.k);
  }
  store.setMeta('idem:index', list);
}

function stableJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(v => stableJSON(v) || 'null').join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => JSON.stringify(k) + ':' + stableJSON(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
/* ── قرارداد اثرانگشت UID (دستور مالک ۲۰۲۶-۱۲-۰۸: P0-3 + P0-4) ─────────
   اثرانگشت نسخه‌دارِ «محتوای دامنه»:
     • v2 = هشِ عملیات بدون فیلدهای ناپایدار: at (مُهر ساخت کلاینت) و
       localId (کتاب‌داری محلی، نه هویت هدف). «id» حذف نمی‌شود — شناسهٔ
       هدفِ رکورد بخشی از معنای عملیات است: put/del روی 19001 با put/del
       روی 19002 یکی نیست (P0-4).
     • retry مشروع: همان UID + همان هدف + همان محتوا (even با at تازه)
       ⇒ duplicate. تغییر محتوا یا هدف با همان UID ⇒ رد صریح.
     • سازگاری رسیدهای قدیمی (P0-3): رسیدِ بدون نسخه (bare-hex) ممکن است
       با قالب‌های قبلی (هشِ کاملِ عملیات شامل at، یا هشِ بی-id) ساخته
       شده باشد؛ مقایسه با «هر دو» شکلِ ممکن انجام می‌شود (فقط تطبیق ⇒
       duplicate؛ هیچ‌کدام ⇒ mismatch). محدودیت صریح: رسیدِ قدیمیِ هشِ
       کامل که کلاینت در retry «at تازه» بفرستد و محتوایش با محاسبهٔ
       content-only هم نخواند ⇒ mismatch صریح (مسیر امن: ارسال با UID تازه)؛
       پذیرش کور UID هرگز رخ نمی‌دهد. */
const UID_FP_SKIP = new Set(['at', 'localId']);
function uidFingerprint(op) {
  const copy = {};
  for (const k of Object.keys(op || {})) if (!UID_FP_SKIP.has(k)) copy[k] = op[k];
  return fingerprint(copy);
}
/* نامزد سازگاری قالب ۱.۳.۱۱ (نسخهٔ زندهٔ پایلوت): هشِ بی-{at,id,localId} —
   یعنی «محتوای دامنه» بدون هدفِ رکورد. رسیدهای همین نسخه با این قالب
   ساخته شده‌اند؛ بی‌این نامزد، retryِ مشروعِ هر عملیاتِ دارای id پس از
   ارتقا، ردِ کاذب مهاجرتی می‌گرفت و uid برای همیشه مسموم می‌شد. */
const UID_FP_SKIP_LEGACY_1311 = new Set(['at', 'id', 'localId']);
function uidFingerprintLegacy1311(op) {
  const copy = {};
  for (const k of Object.keys(op || {})) if (!UID_FP_SKIP_LEGACY_1311.has(k)) copy[k] = op[k];
  return fingerprint(copy);
}
/* رسید تازه همیشه نسخه‌دار ذخیره می‌شود تا مقایسهٔ آینده قطعی باشد */
function uidFingerprintRecord(op) { return { v: 2, fp: uidFingerprint(op) }; }
/* تطبیق رسید ذخیره‌شده با عملیات ارسالی — true فقط برای «همین عملیات» */
function receiptFingerprintMatches(storedFp, op) {
  if (storedFp == null) return true; /* رسید بی‌اثرانگشت (قالب ۱.۳.۱۰) ⇒ duplicate بی‌خرابی */
  const priorRaw = typeof storedFp === 'string' ? storedFp : (storedFp && typeof storedFp.fp === 'string' ? storedFp.fp : null);
  if (!priorRaw) return true;
  const priorV = (storedFp && typeof storedFp === 'object') ? Number(storedFp.v || 1) : 1;
  if (priorV >= 2) return priorRaw === uidFingerprint(op);
  /* قالب‌های بی‌نسخهٔ قدیمی: هشِ کاملِ عملیات (شامل at)، هشِ بی-id (قالب
     ۱.۳.۱۱ زنده) یا هشِ v2ِ محتوا. تطبیق با هر یک ⇒ همان عملیات (و مسیر
     push رسید را به v2 مهاجرت می‌دهد). محدودیت صریح رسیدِ قدیمیِ
     بی-payload: «هدفِ رکورد» در آن ثبت نشده؛ تطبیقش یعنی همان محتوا با
     هدفی که در رسید نیست — رسید v2 از این پس هدف را می‌بندد. */
  return priorRaw === fingerprint(op) || priorRaw === uidFingerprint(op) || priorRaw === uidFingerprintLegacy1311(op);
}

function fingerprint(value) { return crypto.createHash('sha256').update(stableJSON(value)).digest('hex'); }

function push(store, actor, body, ctx = {}) {
  const ops = Array.isArray(body && body.ops) ? body.ops : [];
  if (ops.length > MAX_OPS) return { ok: false, schema_version: SCHEMA_VERSION, error: 'too_many_ops', limit: MAX_OPS };
  const idemKey = body && body.idempotency_key != null ? String(body.idempotency_key).trim() : '';
  if (idemKey && idemKey.length > IDEM_MAX) {
    return { ok: false, schema_version: SCHEMA_VERSION, error: 'bad_idempotency_key', limit: IDEM_MAX };
  }
  // Never reuse another principal/device's response, or accept a different payload.
  // Legacy unbound response caches are intentionally not replayed; sync_log still prevents reapplication.
  const boundKey = 'v2:' + fingerprint({ tenant: tenantCtx.tenantOf(actor), user: actor.user.id, role: actor.role,
    device: actor.device?.id || ctx.device_id || null, key: idemKey });
  const requestHash = fingerprint(ops);
  if (idemKey) {
    const hit = store.getMeta('idem:' + boundKey, null);
    if (hit && hit.response && hit.response.ok) {
      if (hit.fingerprint !== requestHash) return { ok: false, schema_version: SCHEMA_VERSION, error: 'idempotency_payload_mismatch' };
      // A receipt containing private conflict data cannot outlive permission or row changes.
      const current = hit.permission_revision === store.permissionRevision() && (hit.response.conflicts || []).every(c => {
        const row = c.id == null ? null : store.get(c.collection, c.id);
        return c.server ? row && row._version === c.server._version : !row;
      });
      if (current) return Object.assign({}, hit.response, { replayed: true, idempotency_key: idemKey });
    }
  }

  const role = actor.role;
  /* ردیف ۲۱۳: گروه‌های دبیر در همین بسته یک بار حساب می‌شود (نه برای هر ردیف
     از یک push؛ ۲۰۰ ردیف حضور نباید ۲۰۰ بار کل کاربران را بخواند). */
  const writeOpts = role === 'teacher' ? { groups: roster.teacherGroups(store, actor.user) } : undefined;
  const authUser = Object.assign({}, actor.user, { role });
  let operationScope = null, operationScopeRevision = null;
  const scopeForWrite = () => {
    const revision = store.permissionRevision();
    if (!operationScope || operationScopeRevision !== revision) {
      operationScope = policy.buildScope(store, authUser); operationScopeRevision = revision;
    }
    return operationScope;
  };

  /* ردیف ۲۲۷: همهٔ نوشتن‌های این بسته در «یک» تراکنش کران‌دار (سقف MAX_OPS):
     رکورد، audit، نشان UID و شناسهٔ تازه هماهنگ commit می‌شوند (پنجرهٔ
     crash میان رکورد و نشان بسته می‌شود)، هزینهٔ fsync یک‌بار در بسته است
     و خبرِ تغییر (SSE) فقط پس از COMMIT موفق پخش می‌شود. خطای فرار ⇒
     ROLLBACK کامل و پرتاب (پاسخ ۵۰۰؛ هیچ ثبت جزئی روی دیسک نمی‌ماند و
     کلاینت با همان uid دوباره می‌فرستد). رد جزئیِ عملیات‌ها (rejected/
     conflicts) همان قرارداد قبل است: داخل تراکنش ثبت و با بسته commit
     می‌شود. کلید idempotency هم درون همان تراکنش ثبت می‌شود تا پاسخ و
     داده با هم پایدار شوند. */
  return store.withWriteTx(() => {
  const applied = [];
  const conflicts = [];
  const rejected = [];
  const mirrorAccepted = [];
  for (const op of ops) {
    const uid = String(op && op.uid || '');
    if (!uid || uid.length > 80) { rejected.push({ uid, error: 'bad_uid' }); continue; }
    const collection = String(op.collection || '');
    if (!policy.collectionAllowed(collection)) { rejected.push({ uid, error: 'unknown_collection' }); continue; }

    /* idempotency */
    const prior = store.syncReceipt(uid);
    if (prior) {
      if (Number(prior.user_id) !== Number(actor.user.id)) { rejected.push({ uid, error: 'uid_owner_mismatch' }); continue; }
      /* قرارداد UID پایدار (P0-3): تطبیقِ نسخه‌دارِ رسید — قالب‌های قدیمی
         (bare-hex کامل یا محتوا) و تازه (v2) همه پوشیده‌اند؛ پذیرش کور
         UID رخ نمی‌دهد. جزئیات بالای فایل. */
      const priorFp = prior.result && typeof prior.result === 'object' ? prior.result.fingerprint : null;
      if (!receiptFingerprintMatches(priorFp, op)) { rejected.push({ uid, error: 'uid_payload_mismatch' }); continue; }
      /* P0-3 — مهاجرت خودشفا: فقط رسیدِ «هش‌دارِ» بی‌نسخه (bare-hex قالب‌های
         پیشین) به v2 ارتقا می‌یابد. رسیدِ بی‌اثرانگشت (قالب ۱.۳.۱۰) دست‌نخورده
         می‌ماند — اختراعِ اثرانگشت از محتوای retry، محتوای اصلیِ ناشناخته را
         قفلِ اشتباه می‌کند؛ آن مسیر با همان معناشناسی ۱.۳.۱۰ duplicate می‌دهد. */
      const isV2 = priorFp && typeof priorFp === 'object' && Number(priorFp.v) >= 2 && typeof priorFp.fp === 'string';
      if (priorFp != null && !isV2) {
        try { store.syncUpgrade(uid, prior.user_id, { fingerprint: uidFingerprintRecord(op), ack: prior.result?.ack || null }); }
        catch (e) { /* ارتقا هرگز مسیر duplicate را نمی‌بندد */ }
      }
      applied.push(Object.assign({ uid, duplicate: true }, prior.result?.ack || {})); continue;
    }
    const markApplied = ack => {
      store.syncMark(uid, actor.user.id, { fingerprint: uidFingerprintRecord(op), ack });
      applied.push(Object.assign({ uid }, ack));
      mirrorAccepted.push({ op, ack });
    };

    const type = op.type === 'del' ? 'del' : 'put';
    let incoming = Object.assign({}, op.data || {});

    if (type === 'del') {
      const existing = op.id != null ? store.get(collection, op.id) : null;
      if (!existing) { rejected.push({ uid, error: 'not_found' }); continue; }
      if (role !== 'manager' && !policy.grantWrites(Object.assign({}, actor.user, { role })).has(collection) &&
          !policy.teacherCanDelete(store, actor.user, role, collection, existing)) {
        const c = noteRejected(store, actor, ctx, { collection, record_id: op.id, local: incoming, server: existing, reason: 'role_denied' });
        rejected.push({ uid, error: 'role_denied', conflict_id: c.id }); continue;
      }
      // A blind writer may delete a known current revision, but must never
      // receive a conflict containing a row they cannot read.
      if (!policy.canReadFor(authUser, collection) &&
          (op.base_version == null || Number(op.base_version) !== existing._version)) {
        rejected.push({ uid, error: 'conflict_unreadable' }); continue;
      }
      /* ردیف ۴۱ — حذف در برابر ویرایش: اگر نسخهٔ سرور بعد از نسخه‌ای که
         حذف‌کننده می‌شناخت عوض شده باشد، حذف خودکار مجاز نیست؛ ردیف
         می‌ماند و هر دو نسخه برای تصمیم انسانی ثبت می‌شوند. */
      const delDecision = convergence.decide({
        collection, type: 'del', incoming, existing,
        base_version: op.base_version != null ? Number(op.base_version) : null,
        now: nowISO(),
      });
      if (delDecision.action === 'conflict') {
        const rec = openConflict(store, actor, ctx, {
          collection, record_id: Number(op.id), local: incoming, server: existing,
          base_version: op.base_version != null ? Number(op.base_version) : null,
          kind: 'delete_vs_edit', fields: delDecision.fields,
        });
        conflicts.push({ uid, collection, id: op.id, server_version: existing._version, server: existing, conflict_id: rec.id });
        continue;
      }
      store.remove(collection, op.id);
      store.audit({ user_id: actor.user.id, role, device_id: ctx.device_id, collection, record_id: op.id, action: 'delete', before: existing, ip: ctx.ip });
      markApplied({ id: Number(op.id), deleted: true });
      continue;
    }

    /* شناسه: اگر داده شناسه دارد از آن، وگرنه ساخت شناسهٔ جدید */
    let id = op.id != null ? Number(op.id) : (incoming.id != null ? Number(incoming.id) : null);
    const existing = id != null ? store.get(collection, id) : null;

    /* F‑02: تغییر/ساخت نقش فقط با مدیر — پیش از هر مسیر دیگری، حتی پیش از OCC */
    if (collection === 'users' && role !== 'manager') {
      const roleChange = incoming.role !== undefined && (!existing || String(incoming.role) !== String(existing.role));
      if (roleChange) {
        const c = noteRejected(store, actor, ctx, { collection, record_id: id, local: incoming, reason: 'role_change_denied' });
        rejected.push({ uid, error: 'role_change_denied', conflict_id: c.id });
        continue;
      }
    }

    // Authorization must precede OCC: even an error/merge must not expose or change
    // an existing row outside the actor's current scope. Validation ordering for
    // authorized stale edits is otherwise unchanged (the native contract).
    if (!policy.canWriteFor(authUser, collection)) { rejected.push({ uid, error: 'role_denied' }); continue; }
    const blindNoteWrite = role === 'manager' && collection === 'counselor_notes';
    const canReadExisting = policy.canReadFor(authUser, collection);
    if (existing && ((!canReadExisting && !blindNoteWrite) || !policy.rowInScope(scopeForWrite(), collection, existing))) {
      rejected.push({ uid, error: 'out_of_scope' }); continue;
    }

    if (existing) {
      const base = op.base_version != null ? Number(op.base_version) : null;
      /* base=0 تنها برای به‌روزرسانی «اثر انگشت رمز» مجاز است؛ هر دادهٔ دیگر
         با base=0 قدیمی تلقی می‌شود تا OCC دور زده نشود (D‑28). */
      const verifierOnly = Object.keys(incoming).length > 0 && Object.keys(incoming).every(k => k === '__password_verifier');
      const stale = base == null || (base !== existing._version && !(base === 0 && verifierOnly));
      if (stale) {
        if (!canReadExisting) { rejected.push({ uid, error: 'conflict_unreadable' }); continue; }
        /* ردیف ۴۱: تصمیم طبقه‌بندی‌شده بر اساس قواعد دامنه.
           فقط فیلدهای «auto» ادغام می‌شوند؛ هر فیلد حساس ⇒ تعارض. */
        const d = convergence.decide({
          collection, type: 'put', incoming, existing, base_version: base, now: nowISO(),
        });
        if (d.action === 'merge') {
          const merged = convergence.mergedDoc(existing, incoming, d.fields);
          const mergeGate = policy.canWriteRow(store, actor.user, role, collection, merged, existing, writeOpts);
          if (!mergeGate.ok) { rejected.push({ uid, error: mergeGate.error }); continue; }
          const saved = store.update(collection, existing.id, merged);
          store.audit({
            user_id: actor.user.id, role, device_id: ctx.device_id, collection,
            record_id: saved.id, action: 'conflict_auto_merge', before: existing, after: saved,
            ip: ctx.ip,
          });
          markApplied({ id: saved.id, version: saved._version });
          continue;
        }
        if (d.action === 'noop') {
          markApplied({ id: Number(id), version: existing._version });
          continue;
        }
        if (d.action === 'conflict') {
          /* D‑28: هر دو نسخه نگه داشته می‌شوند و برای تصمیم مجاز ثبت می‌گردند */
          const rec = openConflict(store, actor, ctx, {
            collection, record_id: Number(id), local: incoming, server: existing, base_version: base,
            kind: 'edit_vs_edit', fields: d.fields,
          });
          conflicts.push({ uid, collection, id, server_version: existing._version, server: existing, conflict_id: rec.id });
          continue;
        }
        /* action === 'apply' فقط برای استثنای مستندِ verifier است */
      }
    } else if (op.base_version != null && Number(op.base_version) > 0) {
      const rec = openConflict(store, actor, ctx, { collection, record_id: id != null ? Number(id) : null, local: incoming, server: null, base_version: Number(op.base_version) });
      conflicts.push({ uid, collection, id, server_version: 0, server: null, conflict_id: rec.id });
      continue;
    }

    /* ردیف ۱۹۷ (پس از OCC تا عملیات کهنه مثل قرارداد conflict-v1 «تعارض» شود): حتی مدیر نقش اصلی (دانش‌آموز/دبیر/ولی) را جابه‌جا نمی‌کند — فقط میان سمت‌های
       عوامل اجرایی؛ و آخرین مدیرِ فعال سمتش عوض نمی‌شود (همان قاعدهٔ اپ و /api/admin/users) */
    if (collection === 'users' && existing && incoming.role !== undefined &&
        String(incoming.role) !== String(existing.role)) {
      const EXEC = ['manager', 'vice', 'counselor', 'staff', 'office', 'guard'];
      const lastManager = existing.role === 'manager' && !store.all('users').some(x =>
        Number(x.id) !== Number(id) && x.role === 'manager' && x.active !== false);
      if (!EXEC.includes(String(existing.role)) || !EXEC.includes(String(incoming.role)) || lastManager) {
        const c = noteRejected(store, actor, ctx, { collection, record_id: id, local: incoming, reason: 'role_change_denied' });
        rejected.push({ uid, error: 'role_change_denied', conflict_id: c.id });
        continue;
      }
    }

    /* کاربران: نام کاربری = شمارهٔ همراه (یکتا) و رمز اولیه = کد ملی */
    if (collection === 'users') {
      if (incoming.phone !== undefined) incoming.phone = normalizePhone(incoming.phone);
      ['father_phone', 'mother_phone', 'guardian_phone'].forEach(k => {
        if (incoming[k] !== undefined && incoming[k] !== '') incoming[k] = normalizePhone(incoming[k]);
      });
      if (incoming.phone) {
        const dup = auth.phoneTaken(store, incoming.phone, id != null ? id : null);
        if (dup) { rejected.push({ uid, error: 'duplicate_phone', detail: 'این شماره قبلاً برای ' + dup.name + ' ثبت شده' }); continue; }
      }
      /* ردیف ۱۹۴: فقط کلیدهای شناخته‌شدهٔ سطح دسترسی، و فقط برای نقش‌های تیک‌پذیر */
      if (incoming.access !== undefined) {
        const r = incoming.role !== undefined ? incoming.role : (existing ? existing.role : '');
        incoming.access = policy.accessToStore(r, incoming.access);
      }
      /* F‑01: هیچ رمز خام/رمزنگاری‌شده‌ای از کلاینت پذیرفته نمی‌شود */
      delete incoming.password_plain;
      delete incoming.password_enc;
      /* F‑02: تغییر نقش فقط با مدیر — نه از همگام‌سازی/مسیرهای جانبی */
      if (incoming.role !== undefined && existing && String(incoming.role) !== String(existing.role) && role !== 'manager') {
        rejected.push({ uid, error: 'role_change_denied' });
        continue;
      }
      if (!existing && incoming.role !== undefined && role !== 'manager') {
        rejected.push({ uid, error: 'role_change_denied' });
        continue;
      }
      if (!existing) {
        incoming = auth.applyDefaultCredentials(incoming, store);
      } else {
        /* ویرایش نام/کلاس نباید رمز را پاک کند: هر فیلد رمزی که از دستگاه
           نیامده باشد، از همان رکورد سرور نگه داشته می‌شود. */
        for (const f of ['password_hash', 'phone_hash', 'password_enc', 'phone', 'national_id']) {
          if (incoming[f] === undefined && existing[f] !== undefined) incoming[f] = existing[f];
        }
        /* ردیف ۲۰۵: دلیل «پیگیری» با جای تازه پاک می‌شود. store.update ادغام می‌کند؛ دستگاهی
           که کلید followup_reason را «انداخته» (نه خالی کرده) با پایه/رشته/کلاس تازه می‌فرستد،
           پیش‌تر دلیل کهنه را روی سرور نگه می‌داشت و دانش‌آموز با هر pull به پیگیری برمی‌گشت. */
        if (incoming.followup_reason === undefined && String(existing.followup_reason || '').trim() &&
            ['grade', 'field', 'branch', 'class_id'].some(k => incoming[k] !== undefined &&
              String(incoming[k] == null ? '' : incoming[k]) !== String(existing[k] == null ? '' : existing[k]))) {
          incoming.followup_reason = '';
        }
      }
    }

    /* F‑05: زمینهٔ مستأجر فقط از سرور/نشست — هیچ school_id/tenant_id کلاینتی پذیرفته نمی‌شود */
    incoming = tenantCtx.stamp(incoming, actor);
    const gate = policy.canWriteRow(store, actor.user, role, collection, incoming, existing, writeOpts);
    if (!gate.ok) { rejected.push({ uid, error: gate.error }); continue; }

    let saved;
    try {
      if (existing) saved = store.update(collection, existing.id, incoming);
      else saved = store.insert(collection, incoming, { id: id != null ? id : undefined });
    } catch (e) {
      rejected.push({ uid, error: 'write_failed', detail: String(e.message || e).slice(0, 120) });
      continue;
    }

    if (['grades', 'attendance', 'users', 'leaves', 'discipline', 'internships'].includes(collection)) {
      store.audit({
        user_id: actor.user.id, role, device_id: ctx.device_id, collection, record_id: saved.id,
        action: existing ? 'update' : 'create', before: existing || null, after: saved, ip: ctx.ip,
      });
    }
    markApplied({ id: saved.id, version: saved._version });
  }

  require('./mirror-delivery').enqueue(store, actor, mirrorAccepted, ctx);
  const out = { ok: true, schema_version: SCHEMA_VERSION, server_time: nowISO(), applied, conflicts, rejected };
  if (idemKey) { out.idempotency_key = idemKey; idemRemember(store, boundKey, out, requestHash); }
  return out;
  }); /* ردیف ۲۲۷: پایان تراکنش کران‌دار بسته — withWriteTx */
}

module.exports = { pull, push, resolveConflict, ROW_LIMIT, MAX_OPS, SCHEMA_VERSION, convergence, fingerprint, uidFingerprint, uidFingerprintLegacy1311, uidFingerprintRecord, receiptFingerprintMatches };
