// ردیف/FE-01 — بخش دوم ویرایش مأموریت: پایداری خطا/آفلاین و جداسازی مدرسه
//
//   O1  ۴۰۱ + نشست تازه: درخواست نوشتنِ غیرایدپوتنت دوباره شلیک نمی‌شود؛
//       GET و نوشتهٔ دارای idempotency_key دقیقاً یک‌بار تازه می‌شوند
//   O2  «دامنهٔ مدرسه» روی کش پایدار — کشِ مدرسهٔ A روی نشست مدرسهٔ B هرگز
//       خوانده نمی‌شود؛ مدرسهٔ ذخیره‌شده پاک می‌شود (نه نمایش داده می‌شود)
//   O3  صف پر (QUEUE_CAP): عملیات تازه رد می‌شود، بدون حذف عملیات قبلی
//   O4  friendlyError — هیچ کد انگلیسی خام به کاربر نشان داده نمی‌شود
//   O5  نشانگر وضعیت همگام‌سازی — سه حالت «ذخیره‌شده روی دستگاه»،
//       «در انتظار همگام‌سازی»، «همگام‌شده» برای کاربر قابل تشخیص است
//   O6  runSubmit با شکست عملیات ⇒ دکمه آزاد می‌شود و خطا به فراخوانده می‌رسد
//   O7  RTL/زبان: index.html فارسی و راست‌به‌چپ است
//
// خط آخر: FE01-OFFLINE-OK checks=N | FE01-OFFLINE-FAIL failures=N
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = f => read(f).replace(/^'use strict';?\s*/m, '');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  const html = read('client/index.html');
  const dom = new JSDOM(html, {
    url: 'http://127.0.0.1:9/', runScripts: 'outside-only', pretendToBeVisual: true,
    beforeParse(win) {
      win.indexedDB = undefined;                 /* مسیر کشِ روشن محلی (localStorage) */
      win.scrollTo = () => {};
      win.addEventListener('error', ev => console.error('jsdom error:', ev.message));
    },
  });
  const win = dom.window;
  /* S و چیزهای ساخت‌یافته (const) فقط درون همین eval در دسترس‌اند؛
     پس «probe»ها همان‌جا به window بسته می‌شوند تا فراخوانی‌های بعدی به S دسترسی داشته باشند. */
  const SRC = strip('client/formkit.js') + '\n;\n' + strip('client/pages.js') + '\n;\n' + strip('client/app.js') + `\n;
  window.__probe = {
    setSession(s, d, role, user) { S.session = s; S.deviceToken = d; S.role = role; S.user = user; },
    setSchool(s) { S.server = Object.assign({}, S.server, { school: s }); },
    primeData() { S.data = { students: new Map([[1, { id: 1, name: 'دانشجوی الف' }]]) }; },
    writeCacheNow() { _writeCacheNow(); },
    cacheRead: () => cacheRead(),
    fillQueue(n) { S.queue = []; for (let i = 0; i < n; i++) S.queue.push({ uid: 'u' + i }); },
    overflowEnqueue() { const before = S.queue.length; const ok = enqueueOp({ uid: 'overflow' }); return JSON.stringify({ before, after: S.queue.length, accepted: ok, keptFirst: S.queue[0] && S.queue[0].uid === 'u0' }); },
    friendly(name) {
      const map = { rate_limited: friendlyError({ message: 'rate_limited' }), offline: friendlyError({ message: 'Failed to fetch' }), device_revoked: friendlyError({ message: 'device_revoked' }), notfound: friendlyError({ status: 404 }), forbidden: friendlyError({ status: 403 }), unknown: friendlyError({ message: 'totally_unknown_code_xyz' }) };
      return JSON.stringify(map);
    },
    pill(online, offline, q) { S.user = { name: 'مدیر', role: 'manager' }; S.boot = { role: 'manager' }; S.online = online; S.offline = offline; S.queue = q.map(x => ({ uid: x })); return syncStatePillHtml(); },
    apiCall: (path, opts) => api(path, opts),
  };
`;
  win.eval(SRC);

  /* ── O1: قانون «عدم تکرار کورکورانهٔ نوشتن پس از ۴۰۱» ── */
  const o1 = await win.eval(`(() => {
    const jsonResp = (body, status) => ({ status: status || 200, ok: (status || 200) < 300,
      headers: { get: () => null }, json: async () => body });
    window.__calls = [];
    window.__idemSecond = false;
    window.__probe.setSession('expired', 'devtok', 'manager', { name: 'مدیر', role: 'manager' });
    window.fetch = async (url, opts) => {
      const u = String(url); const m = String((opts && opts.method) || 'GET').toUpperCase();
      window.__calls.push(m + ' ' + u.split('?')[0]);
      if (u.indexOf('/api/auth/refresh') !== -1) {
        return jsonResp({ ok: true, session: { token: 'fresh-session' }, device_token: 'devtok2',
          user: { name: 'مدیر', role: 'manager' } });
      }
      if (u.indexOf('/api/probe-write-idem') !== -1) {
        if (!window.__idemSecond) { window.__idemSecond = true; return jsonResp({ ok: false, error: 'unauthorized' }, 401); }
        return jsonResp({ ok: true, applied: true });
      }
      if (u.indexOf('/api/probe-read') !== -1) {
        const gets = window.__calls.filter(c => c.indexOf('/api/probe-read') !== -1).length;
        return gets > 1 ? jsonResp({ ok: true, rows: 3 }) : jsonResp({ ok: false, error: 'unauthorized' }, 401);
      }
      if (u.indexOf('/api/probe-write') !== -1) return jsonResp({ ok: false, error: 'unauthorized' }, 401);
      return jsonResp({ ok: true });
    };
    return (async () => {
      const out = {};
      try { await window.__probe.apiCall('/api/probe-write', { method: 'POST', body: { a: 1 } }); out.writeThrew = false; }
      catch (e) { out.writeThrew = true; }
      out.writeCalls = window.__calls.filter(c => c.indexOf('POST /api/probe-write') === 0).length;
      try { const r = await window.__probe.apiCall('/api/probe-read', { method: 'GET' }); out.readRows = r.rows; } catch (e) { out.readRows = -1; }
      out.readCalls = window.__calls.filter(c => c.indexOf('/api/probe-read') !== -1).length;
      try { const r = await window.__probe.apiCall('/api/probe-write-idem', { method: 'POST', body: { idempotency_key: 'idem-key-123' } }); out.idemApplied = !!r.applied; } catch (e) { out.idemApplied = 'threw:' + e.message; }
      out.idemCalls = window.__calls.filter(c => c.indexOf('/api/probe-write-idem') !== -1).length;
      return JSON.stringify(out);
    })();
  })()`);
  const o1r = JSON.parse(o1);
  check('O1-الف نوشتن غیرایدپوتنت پس از ۴۰۱ دوباره شلیک نشد (دقیقاً ۱ بار)', o1r.writeCalls === 1, 'calls=' + o1r.writeCalls);
  check('O1-ب خطای ۴۰۱ به فراخوانده رسید (حذف بی‌سروصدا نیست)', o1r.writeThrew === true);
  check('O1-ج GET پس از تازه‌سازی نشست دقیقاً یک‌بار تکرار شد و جواب گرفت', o1r.readCalls === 2 && o1r.readRows === 3, JSON.stringify(o1r));
  check('O1-د نوشتهٔ دارای idempotency_key پس از ۴۰۱ امن تکرار شد', o1r.idemCalls === 2 && o1r.idemApplied === true, JSON.stringify(o1r));
  /* ── O2: دامنهٔ مدرسه روی کش پایدار ── */
  const o2 = await win.eval(`(async () => {
    const p = window.__probe;
    const out = {};
    p.setSchool({ id: 1, name: 'مدرسهٔ الف' });
    p.primeData();
    p.writeCacheNow();
    await new Promise(r => setTimeout(r, 30));
    out.savedScope = localStorage.getItem('payesh.cache.school') || '';
    const own = await p.cacheRead();
    out.ownHit = !!(own && own.students && own.students.length === 1);
    p.setSchool({ id: 2, name: 'مدرسهٔ ب' });
    const leaked = await p.cacheRead();
    out.leakedForB = leaked;
    out.localCacheAfterWipe = localStorage.getItem('payesh.cache.data');
    out.scopeMarkerAfterWipe = localStorage.getItem('payesh.cache.school');
    p.setSchool({ id: 1, name: 'مدرسهٔ الف' });
    out.backToA = await p.cacheRead();
    return JSON.stringify(out);
  })()`);
  const o2r = JSON.parse(o2);
  check('O2-الف نوشته با دامنهٔ مدرسهٔ الف علامت خورد', o2r.savedScope.indexOf('id:1') === 0, o2r.savedScope);
  check('O2-ب همان مدرسه: کش خوانده شد', o2r.ownHit === true);
  check('O2-ج مدرسهٔ ب: کش مدرسهٔ الف هرگز نشت نکرد (null)', o2r.leakedForB === null);
  check('O2-د کش روی دیسک واقعاً پاک شد', o2r.localCacheAfterWipe === null && o2r.scopeMarkerAfterWipe === null);
  check('O2-ه بازگشت به الف: دادهٔ مدرسهٔ دیگر دیده نشد', o2r.backToA === null);
  /* ── O3: سقف صف — بدون حذف عملیات قبلی ── */
  win.eval('window.__probe.fillQueue(5000)');
  const o3 = JSON.parse(win.eval('window.__probe.overflowEnqueue()'));
  check('O3-الف صف پر ⇒ عملیات تازه رد شد (false)', o3.accepted === false);
  check('O3-ب هیچ عملیات قبلی حذف نشد (u0 سرجایش)', o3.before === 5000 && o3.after === 5000 && o3.keptFirst === true);

  /* ── O4: هیچ کد انگلیسی خام به کاربر نمی‌رسد ── */
  const o4 = JSON.parse(win.eval('window.__probe.friendly()'));
  for (const [k, v] of Object.entries(o4)) {
    check('O4 خطای «' + k + '» پیام فارسیِ قابل‌فهم است', typeof v === 'string' && v.length > 4 && !/^[a-z_]+$/.test(v) && !/_xyz/.test(v), String(v));
  }

  /* ── O5: نشانگر سه‌حالته قابل تشخیص ── */
  const o5 = JSON.parse(win.eval(`JSON.stringify({
    synced: window.__probe.pill(true, false, []),
    pending: window.__probe.pill(true, false, ['a', 'b']),
    device: window.__probe.pill(false, true, [])
  })`));
  check('O5-الف «ذخیره‌شده روی دستگاه» هنگام آفلاین نشان داده می‌شود', /data-sync-state="device"/.test(o5.device) && o5.device.includes('ذخیره‌شده روی دستگاه'), o5.device.slice(0, 120));
  check('O5-ب «در انتظار همگام‌سازی» هنگام صفِ ناتمام نشان داده می‌شود', /data-sync-state="pending"/.test(o5.pending) && o5.pending.includes('در انتظار همگام‌سازی'), o5.pending.slice(0, 120));
  check('O5-پ «همگام‌شده» هنگام آنلاین و صفِ خالی نشان داده می‌شود', /data-sync-state="synced"/.test(o5.synced) && o5.synced.includes('همگام‌شده'), o5.synced.slice(0, 120));
  /* ── O6: شکست عملیات ⇒ دکمه آزاد و خطا به فراخوان برسد ── */
  const FormKit = require(path.join(ROOT, 'client/formkit.js'));
  const mkEl = () => ({ disabled: false, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } } });
  const btn = mkEl();
  let threw = null;
  const r6 = await FormKit.runSubmit(btn, async () => { throw new Error('network down'); }).catch(e => { threw = e; });
  check('O6-الف شکست عملیات: خطا به فراخوان رسید (runSubmit پرتاب کرد)', threw && threw.message === 'network down');
  check('O6-ب دکمه پس از شکست آزاد شد (disabled=false)', btn.disabled === false && btn.classList.contains('is-busy') === false);
  const btn2 = mkEl();
  const r7 = await FormKit.runSubmit(btn2, async () => 'fine');
  check('O6-ج مسیر موفق دست‌نخورده است', r7.ok === true && r7.result === 'fine' && btn2.disabled === false);

  /* ── O7: RTL + فارسی ── */
  check('O7 index.html دارای lang="fa" dir="rtl" است', /<html[^>]*lang="fa"[^>]*dir="rtl"/.test(html));

  console.log(failed ? `FE01-OFFLINE-FAIL failures=${failed}` : `FE01-OFFLINE-OK checks=${passed}`);
  process.exit(failed ? 1 : 0);
})().catch(e => {
  console.error('FE01-OFFLINE-FAIL fatal — ' + String((e && e.stack) || e).slice(0, 600));
  process.exit(1);
});
