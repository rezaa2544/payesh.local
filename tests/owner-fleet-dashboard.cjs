'use strict';
// آزمون مرورگر ساختگی: داده و نشست ساختگی‌اند و شبکهٔ بیرونی استفاده نمی‌شود.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'apps/owner-panel/web/index.html'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'apps/owner-panel/web/app.js'), 'utf8');
const claims = { typ: 'platform', v: 1, sub: '11111111-1111-4111-8111-111111111111', role: 'platform_owner', exp: Date.now() + 3600000 };
const session = 'platform.v1.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test';
const baseKpi = { schools_total: 2, schools_online: 1, fleet_uptime_pct_24h: 45, students_total: 100, users_active_total: 3, infra_ok: 1, infra_total: 1, alerts_open: 1 };
const tick = () => new Promise(r => setTimeout(r, 15));
async function setup(dashboard, report, role = 'platform_owner') {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
  const win = dom.window;
  win.OWNER_PANEL_NO_AUTOBOOT = true;
  let timer = null;
  win.setInterval = fn => { timer = fn; return 42; };
  win.clearInterval = () => { timer = null; };
  const timeouts = new Map(); let timeoutId = 0;
  win.setTimeout = fn => { const id = ++timeoutId; timeouts.set(id, fn); return id; };
  win.clearTimeout = id => timeouts.delete(id);
  let reportBody = report;
  let resolveUnauthorized;
  let calls = 0;
  const fetch = async url => {
    let body;
    if (url.endsWith('/dashboard')) body = dashboard === null ? { ok: false, error: 'internal_error' } : { ok: true, dashboard };
    else if (url.endsWith('/health/fleet/report')) { calls++; if (reportBody === 'hang') return new Promise(() => {}); if (reportBody === 'deferred-401') return new Promise(r => { resolveUnauthorized = () => r({ status: 401, headers: { get: () => 'application/json' }, json: async () => ({ ok: false, error: 'unauthorized' }) }); }); body = reportBody; }
    else body = { ok: true, tenants: [] };
    return { status: 200, headers: { get: () => 'application/json' }, json: async () => body };
  };
  win.eval(js);
  const currentSession = 'platform.v1.' + Buffer.from(JSON.stringify({ ...claims, role })).toString('base64url') + '.test';
  const app = win.OwnerPanel.createApp({ document: win.document, window: win, fetch, session: currentSession });
  await app.start(); await tick();
  return { win, doc: win.document, app, setReport: r => { reportBody = r; }, timer: () => timer, expire: () => { for (const [id, fn] of timeouts) { timeouts.delete(id); fn(); } }, calls: () => calls, rejectOldSession: () => resolveUnauthorized(), close: () => dom.window.close() };
}
(async () => {
  let passed = 0;
  async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
  const zero = { subscriptions: 0, plans: 0, active_users: 0, open_grants: 0 };
  const active = { subscriptions: 1, plans: 1, active_users: 1, open_grants: 0 };
  const valid = () => ({ ok: true, configured: true, reachable: true, generated_at: Date.now(), kpi: { ...baseKpi } });
  await test('پاسخ ۴۰۱ نشست قبلی، نشست تازه حتی با همان توکن را پاک نمی‌کند', async () => {
    const x = await setup(active, valid());
    x.setReport('deferred-401'); x.timer()(); await tick();
    assert.equal(x.app.setSession(session), true);
    x.rejectOldSession(); await tick();
    assert.ok(x.app.session, 'new session was cleared by an old request');
    x.close();
  });
  await test('اپراتور و پشتیبان در داشبورد به ناوگان اختصاصی مالک دسترسی نمی‌زنند', async () => {
    for (const role of ['platform_operator', 'platform_support']) {
      const x = await setup(active, valid(), role);
      assert.equal(x.calls(), 0); assert.equal(x.doc.querySelector('#dash-fleet'), null);
      await x.app.show('health'); await tick();
      assert.equal(x.calls(), 0, 'non-owner health page must not request fleet data');
      assert.equal(x.doc.querySelector('[data-action="fleet-refresh"]'), null);
      x.close();
    }
  });
  await test('داشبورد خالی هم پایش واقعی را نشان می‌دهد', async () => {
    const x = await setup(zero, valid());
    assert.ok(x.doc.querySelector('#dash-fleet')); assert.ok(x.doc.querySelector('[data-metric="fleet-online"]')); x.close();
  });
  await test('تنظیم‌نشده به جای حذف کارت اعلام می‌شود', async () => {
    const x = await setup(active, { ok: true, configured: false });
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'unconfigured'); x.close();
  });
  await test('قطع سرویس سبز یا بی‌هشدار نمایش داده نمی‌شود', async () => {
    const x = await setup(active, { ok: true, configured: true, reachable: false });
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'unavailable');
    assert.doesNotMatch(x.doc.querySelector('#dash-fleet').textContent, /بدون هشدار/); x.close();
  });
  await test('بدون دادهٔ مدرسه یا زیرساخت سبز نمی‌شود', async () => {
    const r = valid(); r.kpi.schools_total = 0; r.kpi.infra_total = 0; r.kpi.alerts_open = 0;
    const x = await setup(active, r);
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'incomplete'); x.close();
  });
  await test('دادهٔ کهنه سبز نمی‌شود', async () => {
    const r = valid(); r.generated_at -= 30 * 60 * 1000; r.kpi.alerts_open = 0;
    const x = await setup(active, r);
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'stale'); x.close();
  });
  await test('پاسخ ناقص به اشتباه سالم اعلام نمی‌شود', async () => {
    const r = valid(); delete r.kpi.alerts_open;
    const x = await setup(active, r);
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'incomplete');
    assert.doesNotMatch(x.doc.querySelector('#dash-fleet').textContent, /بدون هشدار/); x.close();
  });
  await test('شمارش متناقض با هشدار صفر سبز نمی‌شود', async () => {
    const r = valid(); r.kpi.alerts_open = 0;
    const x = await setup(active, r);
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'incomplete');
    assert.doesNotMatch(x.doc.querySelector('#dash-fleet').textContent, /بدون هشدار/); x.close();
  });
  await test('قطع پس از موفقیت دادهٔ قدیمی را حذف و بازیابی دوباره نمایش داده می‌شود', async () => {
    const x = await setup(active, valid());
    x.setReport({ ok: true, configured: true, reachable: false }); x.timer()(); await tick();
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'unavailable');
    assert.equal(x.doc.querySelector('[data-metric="fleet-online"]'), null);
    x.setReport(valid()); x.timer()(); await tick(); assert.ok(x.doc.querySelector('[data-metric="fleet-online"]')); x.close();
  });
  await test('حتی خطای خلاصهٔ پلتفرم مانع نمایش پایش مستقل نمی‌شود', async () => {
    const x = await setup(null, valid());
    assert.ok(x.doc.querySelector('#dash-fleet')); assert.ok(x.doc.querySelector('#page .state[data-state="error"]')); x.close();
  });
  await test('مدارس برچسب‌خوردهٔ شبیه‌سازی به‌روشنی از واقعیت تفکیک می‌شوند', async () => {
    const r = valid(); r.kpi.labeled_simulation_count = 2;
    const x = await setup(active, r);
    const note = x.doc.querySelector('#dash-fleet [data-fleet="simulation"]');
    assert.ok(note); assert.match(note.textContent, /شبیه‌سازی/); assert.match(note.textContent, /واقعی/); x.close();
  });
  await test('درخواست معلق از مهلت عبور کند دادهٔ قبلی سالم باقی نمی‌ماند و تلاش بعدی ممکن است', async () => {
    const x = await setup(active, valid());
    x.setReport('hang'); x.timer()(); await tick(); x.expire(); await tick();
    assert.equal(x.doc.querySelector('#dash-fleet [data-fleet="status"]').getAttribute('data-state'), 'unavailable');
    assert.equal(x.doc.querySelector('[data-metric="fleet-online"]'), null);
    x.setReport(valid()); x.timer()(); await tick(); assert.ok(x.doc.querySelector('[data-metric="fleet-online"]')); x.close();
  });
  await test('تازه‌سازی دوره‌ای مقدار جدید را جایگزین و تایمر را هنگام خروج پاک می‌کند', async () => {
    const x = await setup(active, valid()); const first = x.doc.querySelector('[data-metric="fleet-online"]').textContent;
    const r = valid(); r.kpi.schools_online = 2; x.setReport(r); assert.equal(typeof x.timer(), 'function');
    x.timer()(); await tick(); assert.notEqual(x.doc.querySelector('[data-metric="fleet-online"]').textContent, first);
    assert.ok(x.calls() >= 2); await x.app.show('plans'); assert.equal(x.timer(), null); x.close();
  });
  console.log('TOTAL ' + passed + '/14');
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
