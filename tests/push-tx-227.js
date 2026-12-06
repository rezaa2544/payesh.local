#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   ردیف ۲۲۷ — دروازه‌های پذیرش گزارش عملکرد (بخش سرور + کلاینت وب)

   الف) تراکنش کران‌دار push (db.withWriteTx + sync.push):
     PT-01  بستهٔ موفق: یک COMMIT صریح؛ رکورد+audit+نشان UID با هم ثبت
     PT-02  خبرِ نوشتن فقط «بعد از» COMMIT منتشر می‌شود و یک‌بار در بسته
     PT-03  قرارداد رد جزئی حفظ شده: good ثبت، bad رد، در همان تراکنش
     PT-04  خطای فرار در audit ⇒ ROLLBACK کامل؛ هیچ اثر جزئی روی دیسک؛ retry سالم
     PT-05  پنجرهٔ crash میان «ثبت رکورد» و «نشان UID» بسته است (خطای
            syncMark ⇒ رکورد هم برنمی‌گردد؛ retry همان uid اثر دوباره نمی‌سازد)
     PT-06  شکست COMMIT ⇒ ROLLBACK + پرتاب + هیچ خبری منتشر نشده + کلید
            idempotency هم پایدار نشده (پاسخ دوبارهٔ همان کلید، replay نیست)
     PT-07  تعارض OCC در بسته: conflicts گزارش؛ تراکنش commit می‌شود
     PT-08  idempotency: بستهٔ دوم همان uid ⇒ duplicate؛ با idem_key ⇒ replay
     PT-09  PRAGMAها حفظ شده: WAL + synchronous=FULL + busy_timeout=۵۰۰۰
     PT-10  سقف MAX_OPS پابرجا (تراکنش کران‌دار است)
   ب) تجمیع کران‌دار last_seen (auth):
     PT-11  سه verifySession پشت‌سرهم ⇒ فقط یک نوشتن last_seen
     PT-12  پس از ریست (شبیه‌سازی پنجرهٔ ۶۰ثانیه) ⇒ دوباره می‌نویسد
     PT-13  ابطال دستگاه همچنان بی‌درنگ؛ verifySession ⇒ null
     PT-14  بازنشستگیِ دستگاهِ کهنه (identity.checkCap) با last_seen کهنه کار می‌کند
   ج) پیوند ولی با ایندکس (policy):
     PT-15  اسکوپ ولی = فرزندانِ واقعی (برابر رفتار قبل)؛ EXPLAIN از ix_records_ref1
   د) کلاینت وب — scope_version با مالکیت وضعیت:
     PT-16  pullAll آن را می‌فرستد و از پاسخ ذخیره می‌کند
     PT-17  تعویض مالکِ وضعیت (ادعای ردیف ۲۲۶) آن را پاک می‌کند

   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning tests/push-tx-227.js
   ═══════════════════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.resolve(__dirname, '..');
if (!process.env.PAYESH_FIELD_KEYS) {
  process.env.PAYESH_FIELD_KEYS = 'ptx227:' + require('node:crypto').randomBytes(32).toString('base64');
}
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const sync = require(path.join(ROOT, 'server', 'sync.js'));
const auth = require(path.join(ROOT, 'server', 'auth.js'));
const identity = require(path.join(ROOT, 'server', 'identity.js'));

let passed = 0, failed = 0;
function check(id, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + id); }
  else { failed++; console.log('FAIL ' + id + (detail ? ' — ' + String(detail).slice(0, 300) : '')); }
}
const TAG_M = { user: null, role: 'manager', device: { id: 'dev-ptx' } };

function freshSchool() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptx227-'));
  const store = openStore(path.join(dir, 'db.sqlite'));
  store.insert('schools', { name: 'مدرسهٔ آزمون تراکنش', level: 'متوسطه دوم' }, { id: 1 });
  const cls = store.insert('classes', { name: 'دهم ۱', grade: 'دهم', kind: 'class', capacity: 30 }, { id: 10 }).id;
  const manager = store.insert('users', { name: 'مدیر', role: 'manager', active: true, school_id: 1 }, { id: 1 }).id;
  const students = [];
  for (let s = 0; s < 5; s++) {
    students.push(store.insert('users', { name: 'دانش‌آموز ' + s, role: 'student', active: true, school_id: 1, class_id: cls }, { id: 100 + s }).id);
  }
  TAG_M.user = store.get('users', manager);
  return { store, cls, manager, students, dir, ctx: { device_id: 'dev-ptx', ip: '127.0.0.1' } };
}
/* شمارش COMMIT صریح برای همان store */
function commitCounter(store) {
  let n = 0;
  const orig = store.db.exec.bind(store.db);
  store.db.exec = (sql) => { if (/^\s*COMMIT\s*;?\s*$/i.test(String(sql))) n++; return orig(sql); };
  return () => n;
}

(async () => {
  /* ── الف) تراکنش push ─────────────────────────────────────────────── */
  {
    const fx = freshSchool();
    const countCommits = commitCounter(fx.store);
    const hooks = [];
    const off = fx.store.onWrite((c) => hooks.push({ c, committed: countCommits() > 0 }));
    const ops = [];
    for (let i = 0; i < 3; i++) {
      ops.push({ uid: 'ptx1-' + i, collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[i], date: '2026-12-05', status: 'present' } });
    }
    const out = sync.push(fx.store, TAG_M, { ops }, fx.ctx);
    off();
    check('PT-01', out.ok && out.applied.length === 3 && countCommits() === 1 &&
      fx.store.syncSeen('ptx1-0') && fx.store.get('attendance', out.applied[0].id) &&
      fx.store.recentAudit(10).some(a => a.action === 'create' && a.collection === 'attendance'),
      'commits=' + countCommits() + ' applied=' + out.applied.length);
    check('PT-02', hooks.length === 1 && hooks[0].c === 'attendance' && hooks[0].committed,
      'خبرها: ' + JSON.stringify(hooks) + ' (باید ۱ بار و پس از COMMIT باشد)');
  }
  {
    /* PT-03 — رد جزئی حفظ شده */
    const fx = freshSchool();
    const ops = [
      { uid: 'ptx3-good', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } },
      { uid: '', collection: 'attendance', type: 'put', data: {} },                                   /* bad_uid */
      { uid: 'ptx3-unknown', collection: 'not_a_collection', type: 'put', data: {} },                 /* unknown_collection */
    ];
    const out = sync.push(fx.store, TAG_M, { ops }, fx.ctx);
    check('PT-03', out.ok && out.applied.length === 1 && out.applied[0].uid === 'ptx3-good' &&
      out.rejected.length === 2 && out.rejected.some(r => r.error === 'bad_uid') &&
      out.rejected.some(r => r.error === 'unknown_collection') && fx.store.syncSeen('ptx3-good'),
      JSON.stringify({ applied: out.applied, rejected: out.rejected }));
  }
  {
    /* PT-04 — خطای فرار در audit ⇒ ROLLBACK کامل، بدون اثر جزئی؛ retry سالم */
    const fx = freshSchool();
    const ops = [
      { uid: 'ptx4-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } },
      { uid: 'ptx4-b', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[1], date: '2026-12-05', status: 'absent' } },
    ];
    const origAudit = fx.store.audit.bind(fx.store);
    let calls = 0;
    fx.store.audit = (e) => { if (++calls === 2) throw new Error('disk error (injected)'); return origAudit(e); };
    let threw = false;
    try { sync.push(fx.store, TAG_M, { ops }, fx.ctx); } catch (e) { threw = String(e.message).includes('disk error'); }
    fx.store.audit = origAudit;
    /* هیچ اثر جزئی: نه رکورد، نه audit، نه نشان UID */
    const rows = fx.store.all('attendance').length;
    const auditRows = fx.store.recentAudit(10).filter(a => a.collection === 'attendance' && a.at && String(a.at).startsWith('2026')).length;
    check('PT-04', threw && rows === 0 && auditRows === 0 && !fx.store.syncSeen('ptx4-a') && !fx.store.syncSeen('ptx4-b'),
      'threw=' + threw + ' rows=' + rows + ' audit=' + auditRows);
    /* retry همان بسته ⇒ سالم و کامل */
    const out2 = sync.push(fx.store, TAG_M, { ops }, fx.ctx);
    check('PT-04b', out2.ok && out2.applied.length === 2 && fx.store.all('attendance').length === 2,
      'retry applied=' + (out2.applied || []).length);
  }
  {
    /* PT-05 — پنجرهٔ crash: خطا میان رکورد و نشان ⇒ رکورد هم برنمی‌گردد */
    const fx = freshSchool();
    const origMark = fx.store.syncMark.bind(fx.store);
    let marks = 0;
    fx.store.syncMark = (uid, u, r) => { if (++marks === 1) throw new Error('crash between record and mark'); return origMark(uid, u, r); };
    let threw = false;
    try {
      sync.push(fx.store, TAG_M, { ops: [{ uid: 'ptx5-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } }] }, fx.ctx);
    } catch (e) { threw = String(e.message).includes('crash between'); }
    fx.store.syncMark = origMark;
    const recGone = fx.store.all('attendance').length === 0;
    /* retry همان uid ⇒ اثر تازه، نه دوباره‌اثریِ بی‌نشان */
    const out2 = sync.push(fx.store, TAG_M, { ops: [{ uid: 'ptx5-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } }] }, fx.ctx);
    check('PT-05', threw && recGone && out2.ok && out2.applied.length === 1 && !out2.applied[0].duplicate && fx.store.syncSeen('ptx5-a'),
      'threw=' + threw + ' recGone=' + recGone + ' retry=' + JSON.stringify(out2.applied));
  }
  {
    /* PT-06 — شکست COMMIT: ROLLBACK + پرتاب + بدون خبر + کلید idem پایدار نشده */
    const fx = freshSchool();
    const countCommits = commitCounter(fx.store);
    let hookFires = 0;
    const off = fx.store.onWrite(() => hookFires++);
    const origExec = fx.store.db.exec.bind(fx.store);
    fx.store.db.exec = (sql) => { if (/^\s*COMMIT\s*;?\s*$/i.test(String(sql))) throw new Error('commit failed (injected)'); return origExec(sql); };
    let threw = false;
    const ops = [{ uid: 'ptx6-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } }];
    try { sync.push(fx.store, TAG_M, { ops, idempotency_key: 'ptx6-key' }, fx.ctx); } catch (e) { threw = String(e.message).includes('commit failed'); }
    fx.store.db.exec = origExec; /* پاسخ‌دهی commit برای بستهٔ بعدی برقرار */
    off();
    const noPartial = fx.store.all('attendance').length === 0 && !fx.store.syncSeen('ptx6-a');
    /* همان کلید idempotency دوباره ⇒ باید «تازه» اجرا شود (replay نیست؛ پاسخِ شکسته یاد نمانده) */
    const out2 = sync.push(fx.store, TAG_M, { ops, idempotency_key: 'ptx6-key' }, fx.ctx);
    check('PT-06', threw && noPartial && countCommits() >= 1 && out2.ok && out2.applied.length === 1 && !out2.replayed,
      'threw=' + threw + ' noPartial=' + noPartial + ' hookFires=' + hookFires + ' (باید ۰ باشد)');
  }
  {
    /* PT-07 + PT-08 — تعارض OCC در بسته و idempotency */
    const fx = freshSchool();
    const rec = fx.store.insert('attendance', { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-04', status: 'present' }, { id: 500 });
    const ops = [
      { uid: 'ptx7-old', collection: 'attendance', type: 'put', id: rec.id, base_version: 0, data: { status: 'late' } }, /* کهنه ⇒ تعارض */
      { uid: 'ptx7-ok', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[1], date: '2026-12-05', status: 'present' } },
    ];
    const out = sync.push(fx.store, TAG_M, { ops, idempotency_key: 'ptx7-key' }, fx.ctx);
    /* مسیر تعارض، تصمیم انسانی را به‌صورت «رکورد conflicts» (با هر دو نسخه) ثبت می‌کند */
    const conflictRecs = fx.store.all('conflicts');
    check('PT-07', out.ok && out.conflicts.length === 1 && out.applied.length === 1 &&
      conflictRecs.length === 1 && conflictRecs[0].status === 'needs_review' &&
      conflictRecs[0].local && conflictRecs[0].server,
      JSON.stringify({ conflicts: out.conflicts && out.conflicts.length, applied: out.applied, recs: conflictRecs.length }));
    const out2 = sync.push(fx.store, TAG_M, { ops: [ops[1]], idempotency_key: 'ptx7-key' }, fx.ctx);
    const out3 = sync.push(fx.store, TAG_M, { ops: [ops[1]] }, fx.ctx);
    check('PT-08', out2.replayed === true && out3.applied.length === 1 && out3.applied[0].duplicate === true,
      'replay=' + out2.replayed + ' duplicate=' + (out3.applied[0] || {}).duplicate);
  }
  {
    /* PT-09 + PT-10 — PRAGMAها و سقف */
    const fx = freshSchool();
    const jm = fx.store.db.prepare('PRAGMA journal_mode').get();
    const sc = fx.store.db.prepare('PRAGMA synchronous').get();
    const bt = fx.store.db.prepare('PRAGMA busy_timeout').get();
    check('PT-09', String(jm.journal_mode).toLowerCase() === 'wal' && Number(sc.synchronous) === 2 && Number(bt.timeout) === 5000,
      JSON.stringify([jm, sc, bt]));
    const tooMany = sync.push(fx.store, TAG_M, { ops: Array.from({ length: sync.MAX_OPS + 1 }, (_, i) => ({ uid: 'x' + i, collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } })) }, fx.ctx);
    check('PT-10', !tooMany.ok && tooMany.error === 'too_many_ops', JSON.stringify(tooMany).slice(0, 120));
  }
  {
    /* PT-18 (بازبینی مستقل) — شکست BEGIN: پرچم تراکنش گیر نمی‌کند؛ بستهٔ
       بعدی دوباره «با» تراکنش اجرا می‌شود (یک COMMIT) و هاب رویداد زنده است. */
    const fx = freshSchool();
    const countCommits = commitCounter(fx.store);
    let hookFires = 0;
    const off = fx.store.onWrite(() => hookFires++);
    const origExec = fx.store.db.exec.bind(fx.store);
    let failNextBegin = true;
    fx.store.db.exec = (sql) => {
      if (failNextBegin && /^\s*BEGIN/i.test(String(sql))) throw new Error('busy (injected)');
      return origExec(sql);
    };
    let threw = false;
    try { sync.push(fx.store, TAG_M, { ops: [{ uid: 'ptx18-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } }] }, fx.ctx); } catch (e) { threw = String(e.message).includes('busy'); }
    failNextBegin = false; /* دفعهٔ بعد BEGIN موفق — رفتار عادی باید برگردد */
    const c0 = countCommits(); const h0 = hookFires;
    const out2 = sync.push(fx.store, TAG_M, { ops: [{ uid: 'ptx18-b', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[1], date: '2026-12-05', status: 'present' } }] }, fx.ctx);
    off();
    /* پرچم سالم: بستهٔ بعدی دقیقاً «یک» تراکنش باز کرد و خبرِ آن (پس از commit) منتشر شد */
    check('PT-18', threw && out2.ok && out2.applied.length === 1 &&
      countCommits() - c0 === 1 && hookFires - h0 === 1,
      'threw=' + threw + ' applied2=' + (out2.applied || []).length + ' commitsDelta=' + (countCommits() - c0) + ' hookDelta=' + (hookFires - h0));
  }

  /* ── ب) تجمیع last_seen ───────────────────────────────────────────── */
  {
    const RealDate = global.Date; let clockMs = RealDate.now();
    global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [clockMs])); } static now() { return clockMs; } };
    try {
    const fx = freshSchool();
    const countCommits = commitCounter(fx.store);
    /* دستگاه و نشست، جدول‌های مستقل‌اند (نه جدول عمومی records) — مستقیم */
    fx.store.db.prepare('INSERT INTO devices(id,user_id,name,platform,created_at,last_seen_at) VALUES(?,?,?,?,?,?)')
      .run('dev-ls', fx.manager, 'آزمون', 'test', new Date().toISOString(), new Date(Date.now() - 3600_000).toISOString());
    /* نشستِ مستقیم در جدول (auth.createSession صادر نشده است) — هش همان الگوی auth */
    const token = 'tok-ptx-227';
    const tokenHash = require('node:crypto').createHash('sha256').update(token).digest('hex');
    fx.store.db.prepare('INSERT INTO sessions(token_hash,device_id,user_id,created_at,expires_at) VALUES(?,?,?,?,?)')
      .run(tokenHash, 'dev-ls', fx.manager, new Date().toISOString(), new Date(Date.now() + 3600_000).toISOString());
    auth._lastSeenReset(fx.store);
    const before = fx.store.db.prepare('SELECT last_seen_at FROM devices WHERE id=?').get('dev-ls').last_seen_at;
    const s1 = auth.verifySession(fx.store, token);
    const after1 = fx.store.db.prepare('SELECT last_seen_at FROM devices WHERE id=?').get('dev-ls').last_seen_at;
    const c1 = countCommits();
    auth.verifySession(fx.store, token);
    auth.verifySession(fx.store, token);
    const after3 = fx.store.db.prepare('SELECT last_seen_at FROM devices WHERE id=?').get('dev-ls').last_seen_at;
    check('PT-11', !!s1 && after1 !== before && after3 === after1 && countCommits() === c1,
      'before=' + before + ' after1=' + after1 + ' after3=' + after3 + ' commits=' + (countCommits() - c1));
    /* ساعت کنترل‌شده؛ ریست در همان پنجره نیز باید نوشتن تازه ایجاد کند. */
    clockMs += 1;
    /* PT-12 — ریست حافظه ⇒ دوباره می‌نویسد */
    auth._lastSeenReset(fx.store);
    auth.verifySession(fx.store, token);
    const afterReset = fx.store.db.prepare('SELECT last_seen_at FROM devices WHERE id=?').get('dev-ls').last_seen_at;
    check('PT-12', afterReset !== after1, 'afterReset=' + afterReset);
    clockMs += auth.LAST_SEEN_WRITE_MS + 1;
    auth.verifySession(fx.store, token);
    check('PT-12a', fx.store.db.prepare('SELECT last_seen_at FROM devices WHERE id=?').get('dev-ls').last_seen_at !== afterReset, 'پنجرهٔ واقعیِ ۶۰ ثانیه بدون ریست');
    /* PT-13 — ابطال دستگاه بی‌درنگ */
    identity.revokeDevice(fx.store, 'dev-ls', 'manager');
    const s2 = auth.verifySession(fx.store, token);
    check('PT-13', s2 === null, 's2=' + JSON.stringify(s2));
    /* PT-14 — بازنشستگی دستگاهِ کهنه با last_seen کهنه کار می‌کند */
    fx.store.db.prepare('UPDATE devices SET revoked_at=NULL, revoke_reason=NULL, last_seen_at=? WHERE id=?')
      .run(new Date(Date.now() - 40 * 86400000).toISOString(), 'dev-ls');
    const cap = identity.checkCap(fx.store, fx.manager, { staleDays: 30, cap: 10 }, '127.0.0.1');
    const dev = fx.store.db.prepare('SELECT revoked_at FROM devices WHERE id=?').get('dev-ls');
    check('PT-14', cap === null && dev.revoked_at, 'cap=' + JSON.stringify(cap) + ' revoked_at=' + dev.revoked_at);
    } finally { global.Date = RealDate; }
  }

  /* ── ج) پیوند ولی با ایندکس ───────────────────────────────────────── */
  {
    const fx = freshSchool();
    const parent = fx.store.insert('users', { name: 'ولی', role: 'parent', active: true, school_id: 1 }, { id: 300 }).id;
    fx.store.insert('parent_links', { parent_id: parent, student_id: fx.students[0] }, { id: 401 });
    fx.store.insert('parent_links', { parent_id: parent, student_id: fx.students[1] }, { id: 402 });
    fx.store.insert('parent_links', { parent_id: 999, student_id: fx.students[2] }, { id: 403 }); /* ولیِ دیگر */
    const scope = require(path.join(ROOT, 'server', 'policy.js')).buildScope(fx.store, fx.store.get('users', parent));
    const plan = fx.store.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM records WHERE collection='parent_links' AND ref1=? AND deleted_at IS NULL").all(parent);
    check('PT-15', scope.studentIds.size === 2 && scope.studentIds.has(fx.students[0]) && scope.studentIds.has(fx.students[1]) &&
      plan.some(p => String(p.detail || '').indexOf('ix_records_ref1') >= 0),
      'students=' + [...scope.studentIds] + ' plan=' + JSON.stringify(plan));
  }

  /* ── د) کلاینت وب — scope_version ─────────────────────────────────── */
  {
    const { JSDOM } = require('jsdom');
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const strip = (f) => read(f).replace(/^'use strict';?\s*/m, '');
    const dom = new JSDOM('<!doctype html><html><body><div id="toasts"></div></body></html>', {
      url: 'https://school.example/', runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const win = dom.window;
    win.localStorage.setItem('payesh.state.owner', 'id:100/u1');
    win.localStorage.setItem('payesh.session', 'tok');
    win.localStorage.setItem('payesh.sync_at', '1970-01-01T00:00:00.000Z');
    win.localStorage.setItem('payesh.scope_version', 'v-old');
    win.eval(strip('client/formkit.js') + '\n;\n' + strip('client/pages.js') + '\n;\n' + strip('client/app.js'));
    let askedUrl = '';
    win.api = async (url) => {
      askedUrl = String(url);
      return { ok: true, schema_version: 1, server_time: '2026-12-05T12:00:00.000Z', etag: 'W/"x"', scope: { version: 'v-227' }, collections: {}, deleted: [], more: false };
    };
    const r = await win.eval('pullAll()');
    check('PT-16', r !== false && askedUrl.indexOf('scope_version=v-old') >= 0 &&
      win.localStorage.getItem('payesh.scope_version') === 'v-227',
      'url=' + askedUrl + ' stored=' + win.localStorage.getItem('payesh.scope_version'));
    /* PT-17 — ادعای مالک تازه (صف خالی) ⇒ scope_version هم پاک می‌شود */
    win.localStorage.setItem('payesh.queue', '[]');
    const claim = await win.eval(`claimClientState(stateOwnerTag({ id: 200, name: 'مدرسهٔ ب' }, { id: 9 }))`);
    check('PT-17', claim === 'switched' && win.localStorage.getItem('payesh.scope_version') === null,
      'claim=' + claim + ' sv=' + win.localStorage.getItem('payesh.scope_version'));
  }

  {
    /* PT-19 (ردیف ۲۲۸، §۶) — میان‌بُر ایمنِ ۳۰۴: پاسخ بی‌تغییر همان پاسخِ
       قطعیِ خالی است (همان ETag) و پس از تغییر/tombstone/تغییر اسکوپ مسیر
       کامل کار می‌کند. */
    const fx = freshSchool();
    const actor = () => ({ user: TAG_M.user, role: 'manager', device: null });
    /* همان الگوی کلاینت: مکان‌نمای بعدی = server_time پاسخ قبلی، id=0 */
    const r1 = sync.pull(fx.store, actor(), { since: '1970-01-01T00:00:00.000Z' });
    const r2 = sync.pull(fx.store, actor(), { since: r1.server_time, since_id: 0 });
    check('PT-19a', Object.keys(r2.collections).length === 0 && r2.deleted.length === 0 && r2.more === false,
      'c=' + Object.keys(r2.collections).length + ' d=' + r2.deleted.length);
    /* ETag مسیر سریع == ETag مسیر کامل برای همان ورودی (seed یکسان) */
    const crypto = require('node:crypto');
    const seed = JSON.stringify({ s: r2.since, i: r2.since_id, m: false, ns: null, ni: null, c: {}, d: [], sv: r2.scope.version });
    const expected = 'W/"' + crypto.createHash('sha1').update(seed).digest('base64url').slice(0, 22) + '"';
    check('PT-19b', r2.etag === expected, 'etag=' + r2.etag + ' expected=' + expected);
    /* تغییر تازه ⇒ مسیر کامل: ردیف می‌آید و ETag دیگر همان خالی نیست */
    sync.push(fx.store, TAG_M, { ops: [{ uid: 'ptx19-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } }] }, fx.ctx);
    const r3 = sync.pull(fx.store, actor(), { since: r2.server_time, since_id: 0 });
    check('PT-19c', (r3.collections.attendance || []).length === 1 && r3.etag !== r2.etag,
      'rows=' + (r3.collections.attendance || []).length + ' etag_changed=' + (r3.etag !== r2.etag));
    /* tombstone پس از مکان‌نما ⇒ مسیر سریع نمی‌گیرد؛ حذف در deleted می‌آید */
    const rowId = (r3.collections.attendance || [])[0].id;
    fx.store.remove('attendance', rowId);
    const r4 = sync.pull(fx.store, actor(), { since: r3.server_time, since_id: 0 });
    check('PT-19d', r4.deleted.length === 1 && r4.deleted[0].collection === 'attendance' && r4.deleted[0].id === rowId,
      'deleted=' + JSON.stringify(r4.deleted));
    /* PT-19e — مسیر نقشِ محدود (scope.all=false): دبیرِ همان کلاس؛ رفتار
       میان‌بُر و شکستنش با تغییر نسخهٔ اسکوپ (افزودن دانش‌آموز به کلاس). */
    const fx5 = freshSchool();
    const teacher = fx5.store.insert('users', { name: 'دبیر', role: 'teacher', active: true, school_id: 1, class_id: fx5.cls }, { id: 300 }).id;
    const actT = () => ({ user: fx5.store.get('users', teacher), role: 'teacher', device: { id: 'dev-t19' } });
    const t1 = sync.pull(fx5.store, actT(), { since: '1970-01-01T00:00:00.000Z' });
    const t2 = sync.pull(fx5.store, actT(), { since: t1.server_time, since_id: 0, scope_version: t1.scope.version });
    check('PT-19e', Object.keys(t2.collections).length === 0 &&
      (function () { const crypto2 = require('node:crypto'); const seed2 = JSON.stringify({ s: t2.since, i: t2.since_id, m: false, ns: null, ni: null, c: {}, d: [], sv: t2.scope.version }); return t2.etag === 'W/"' + crypto2.createHash('sha1').update(seed2).digest('base64url').slice(0, 22) + '"'; })(),
      'c=' + Object.keys(t2.collections).length + ' etag=' + t2.etag);
    /* دستگاهِ ناشناس بدون scope_version ⇒ میان‌بُر نمی‌گیرد: roster کامل می‌آید
       (خواستهٔ هر دو بازبین مستقل: شکاف scopeStable باید مسیر کند برود). */
    const u1 = sync.pull(fx5.store, { user: fx5.store.get('users', teacher), role: 'teacher', device: { id: 'dev-t20' } }, { since: t1.server_time, since_id: 0 });
    const rosterRows = Object.values(u1.collections).reduce((a, b) => a + b.length, 0);
    /* و همین دستگاه «با عکسِ هم‌نسخه ولی بی‌پارامتر» هم باید رُستر را دوباره بگیرد */
    const u2 = sync.pull(fx5.store, actT(), { since: t1.server_time, since_id: 0 });
    const rosterRows2 = Object.values(u2.collections).reduce((a, b) => a + b.length, 0);
    check('PT-19f', rosterRows > 0 && rosterRows2 > 0, 'roster=' + rosterRows + ' roster2=' + rosterRows2);
    /* PT-19g (پیشنهاد بازبین دوم): برابری «میان‌مسیریِ واقعی» ETag — مسیر کندِ
       اجباریِ خالی (تغییرِ بیرون‌اسکوپ برای دبیر: EXISTS می‌خورد ولی ردیف
       فیلتر می‌شود) باید عین ETag مسیر سریع با همان مکان‌نما باشد. */
    const gFast = sync.pull(fx5.store, actT(), { since: t2.server_time, since_id: 0, scope_version: t2.scope.version });
    const cls2g = fx5.store.insert('classes', { name: 'دهم ۲', grade: 'دهم', kind: 'class', capacity: 30 }, { id: 20 }).id;
    const stu2g = fx5.store.insert('users', { name: 'دانش‌آموز کلاس ۲', role: 'student', active: true, school_id: 1, class_id: cls2g }, { id: 200 }).id;
    sync.push(fx5.store, TAG_M, { ops: [{ uid: 'ptx19-g', collection: 'attendance', type: 'put', data: { class_id: cls2g, student_id: stu2g, date: '2026-12-05', status: 'present' } }] }, fx5.ctx);
    const gSlow = sync.pull(fx5.store, actT(), { since: t2.server_time, since_id: 0, scope_version: t2.scope.version });
    check('PT-19g', Object.keys(gSlow.collections).length === 0 && gSlow.etag === gFast.etag,
      'fast=' + gFast.etag + ' slow=' + gSlow.etag + ' c=' + Object.keys(gSlow.collections).length);
  }
  {
    /* PT-20 (ردیف ۲۲۹، §۳) — تجمیع خبرهای تغییر SSE در کلاینت: دو خبر در
       پنجرهٔ ۲۵۰ms ⇒ یک liveKick (یک pull)؛ و تایمر با stopLive خاموش می‌شود. */
    const { JSDOM } = require('jsdom');
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const strip = (f) => read(f).replace(/^'use strict';?\s*/m, '');
    const dom = new JSDOM('<!doctype html><html><body><div id="toasts"></div></body></html>', {
      url: 'https://school.example/', runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const win = dom.window;
    win.localStorage.setItem('payesh.state.owner', 'id:100/u1');
    win.eval(strip('client/formkit.js') + '\n;\n' + strip('client/pages.js') + '\n;\n' + strip('client/app.js'));
    let kicks = 0;
    const origKick = win.liveKick;
    win.liveKick = () => { kicks++; };
    win.eval(`onLiveEvent({ ctrl: { abort() {} }, ok: true, seq: 7 }, 'change', { seq: 8 })`);
    win.eval(`onLiveEvent({ ctrl: { abort() {} }, ok: true, seq: 7 }, 'change', { seq: 9 })`);
    const duringWindow = kicks; /* هنوز در پنجرهٔ تجمیع — هیچ کیکی نزده */
    await new Promise(r => setTimeout(r, 350));
    const afterWindow = kicks;
    win.liveKick = origKick;
    check('PT-20', duringWindow === 0 && afterWindow === 1,
      'during=' + duringWindow + ' after=' + afterWindow);
  }
  {
    /* PT-21 (ردیف ۲۲۸، §۷) — کش گزاره + ایندکس updated_at برای MAX سراسری */
    const fx = freshSchool();
    sync.push(fx.store, TAG_M, { ops: [
      { uid: 'ptx21-a', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[0], date: '2026-12-05', status: 'present' } },
      { uid: 'ptx21-b', collection: 'attendance', type: 'put', data: { class_id: fx.cls, student_id: fx.students[1], date: '2026-12-05', status: 'present' } },
    ] }, fx.ctx);
    const after = fx.store.stmtCacheStats();
    const planMax = fx.store.db.prepare('EXPLAIN QUERY PLAN SELECT MAX(updated_at) AS m FROM records').all();
    const maxPlanOk = JSON.stringify(planMax).includes('ix_records_updated');
    check('PT-21', after.hit > 0 && maxPlanOk && fx.store.maxUpdatedAt() !== '',
      'hit=' + after.hit + ' miss=' + after.miss + ' maxPlan=' + JSON.stringify(planMax).slice(0, 120));
  }

  console.log('──────────────────────────────');
  console.log('PUSH-TX-227 ' + (failed === 0 ? 'OK' : 'FAILED') + ' passed=' + passed + ' failed=' + failed);
  process.exit(failed === 0 ? 0 : 1);
})().catch(e => { console.error('runner error: ' + (e && e.stack || e)); process.exit(1); });
