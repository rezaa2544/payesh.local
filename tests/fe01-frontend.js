// ردیف/FE-01 — سنجش واقعی رفتار دکمهٔ ارسال و جستجو در پنل وب (jsdom ← سرور واقعی)
//
//   F1  rapid-click: ۵ کلیک پیاپی روی کنش ثبت ⇒ بدنهٔ کنش دقیقاً یک‌بار اجرا می‌شود
//       (گذشته: هر کلیک جدا اجرا می‌شد؛ دکمه فقط با CSS نشانگر می‌شد و کلیک کیبورد
//       دست‌نخورده می‌ماند) — شمارش قبل/بعد در خروجی چاپ می‌شود.
//   F2  عنصر بدون قابلیت disabled (مثلاً div) هم با گارد is-busy محافظت می‌شود
//   F3  حین اجرای کنش: disabled=true و aria-busy=true؛ بعد از پایان: برداشته می‌شود
//   F4  جستجو: ۱۰ رویداد input پیاپی ⇒ دقیقاً ۱ رندر پس از ۲۵۰ms (شمارنده روی خود render)
//   F5  ۳ فراخوانی render() روی صفحهٔ خانه ⇒ صفر درخواست شبکه (داده از حافظهٔ محلی می‌آید)
//
// خط آخر: FE01-FRONTEND-OK checks=N | FE01-FRONTEND-FAIL failures=N
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-fe01-'));
const env = Object.assign({}, process.env, { PAYESH_DATA: TMP, PAYESH_LOG: '0', PAYESH_AUTO_BACKUP: '0' });

const seed = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/seed.js', '--fresh'], { cwd: ROOT, env, encoding: 'utf8' });
const code = (seed.stdout.match(/[A-Z0-9]{4}-[A-Z0-9]{4}/) || [])[0];
if (!code) { console.error(seed.stdout, seed.stderr); throw new Error('کد پیوند پیدا نشد'); }

let PORT, BASE, child, childExited = false;
process.on('exit', () => { childExited = true; try { child && child.kill('SIGKILL'); } catch (e) { /* noop */ } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function freePort() {
  return new Promise(res => { const s = require('net').createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
async function api(p, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (opts.token) headers.authorization = 'Bearer ' + opts.token;
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.json();
}

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = f => read(f).replace(/^'use strict';?\s*/m, '');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  PORT = await freePort();
  BASE = 'http://127.0.0.1:' + PORT;
  child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'],
    { cwd: ROOT, env: Object.assign({}, env, { PORT: String(PORT), HOST: '127.0.0.1' }), stdio: 'ignore' });
  child.on('exit', c => { if (!childExited) console.error('سرور بسته شد: ' + c); });
  for (let i = 0; i < 60; i++) { try { const h = await api('/api/health'); if (h.ok) break; } catch (e) { /* wait */ } await sleep(150); }

  const mgr = await api('/api/auth/pair', { method: 'POST', body: { code } });
  assert.ok(mgr.session, 'ورود مدیر');

  const html = read('client/index.html');
  let fetchCount = 0;
  const dom = new JSDOM(html, {
    url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true,
    beforeParse(win) {
      win.fetch = (u, o) => { fetchCount += 1; return fetch(new URL(String(u), BASE), o); };
      win.indexedDB = undefined;
      win.addEventListener('error', ev => { console.error('jsdom error:', ev.message); });
      win.addEventListener('unhandledrejection', ev => { console.error('jsdom rejection:', ev.reason && ev.reason.message); });
    },
  });
  const win = dom.window;
  win.localStorage.setItem('payesh.session', mgr.session.token);
  win.localStorage.setItem('payesh.device', mgr.device_token);
  win.scrollTo = () => {};
  win.eval(strip('client/formkit.js') + '\n;\n' + strip('client/pages.js') + '\n;\n' + strip('client/app.js'));
  win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
  await sleep(400);
  win.eval('start()');
  let mounted = false;
  for (let i = 0; i < 120; i++) {
    if (win.document.querySelector('.shell, .sidebar, .bottomnav')) { mounted = true; break; }
    await sleep(100);
  }
  assert.ok(mounted, 'پوستهٔ برنامه رندر نشد');
  await sleep(600);

  /* ── F1/F3: rapid-click روی دکمهٔ ثبت (۵ کلیک پیاپی) ── */
  await win.eval(`(() => {
    window.__probeCount = 0;
    window.SCHED_ACTIONS = {
      'fe01-probe': function () {
        window.__probeCount += 1;
        return new Promise(function (r) { setTimeout(r, 80); });
      },
    };
    var b = document.createElement('button');
    b.className = 'btn primary';
    b.id = 'fe01-probe-btn';
    b.setAttribute('data-act', 'fe01-probe');
    b.textContent = 'ثبت';
    document.body.appendChild(b);
  })()`);
  const btn = win.document.getElementById('fe01-probe-btn');
  for (let i = 0; i < 5; i++) btn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  const disabledDuring = btn.disabled === true;
  const ariaDuring = btn.getAttribute('aria-busy') === 'true';
  await sleep(900);
  const probeCount = win.eval('window.__probeCount');
  check('F1 rapid-click: ۵ کلیک پیاپی ⇒ ۱ اجرا (شمارش واقعی)', probeCount === 1, 'اجراها = ' + probeCount);
  check('F3-الف حین اجرا: disabled=true و aria-busy=true', disabledDuring && ariaDuring, 'disabled=' + disabledDuring + ' aria-busy=' + ariaDuring);
  check('F3-ب پس از پایان: قفل برداشته شد', btn.disabled === false && btn.getAttribute('aria-busy') !== 'true', 'disabled=' + btn.disabled);

  /* ── F2: عنصر div (بدون disabled) با گارد is-busy محافظت می‌شود ── */
  await win.eval(`(() => {
    window.__probe2Count = 0;
    window.SCHED_ACTIONS['fe01-probe2'] = function () {
      window.__probe2Count += 1;
      return new Promise(function (r) { setTimeout(r, 80); });
    };
    var d = document.createElement('div');
    d.id = 'fe01-probe-div';
    d.tabIndex = 0;
    d.setAttribute('data-act', 'fe01-probe2');
    d.textContent = 'ثبت';
    document.body.appendChild(d);
  })()`);
  const div = win.document.getElementById('fe01-probe-div');
  for (let i = 0; i < 5; i++) div.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  const probe2Count = win.eval('window.__probe2Count');
  check('F2 rapid-click روی div (بی‌disabled) ⇒ ۱ اجرا', probe2Count === 1, 'اجراها = ' + probe2Count);

  /* ── F4: جستجو — ۱۰ ورودی پیاپی ⇒ ۱ رندر ── */
  const renders = await win.eval(`(() => {
    window.__renderCount = 0;
    var original = render;
    render = function () { window.__renderCount += 1; return original(); };
    var box = document.createElement('input');
    box.setAttribute('data-search', 'q');
    box.value = '';
    document.body.appendChild(box);
    for (var i = 1; i <= 10; i++) {
      box.value = 'دانش‌آموز ' + i;
      box.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
    return 'armed';
  })()`);
  assert.strictEqual(renders, 'armed');
  await sleep(500);
  const renderCount = win.eval('window.__renderCount');
  check('F4 جستجو: ۱۰ رویداد input ⇒ دقیقاً ۱ رندر (debounce ۲۵۰ms)', renderCount === 1, 'رندرها = ' + renderCount);

  /* ── F5: render() روی صفحهٔ خانه ⇒ صفر درخواست شبکه ── */
  fetchCount = 0;
  await win.eval(`for (var i = 0; i < 3; i++) render();`);
  await sleep(200);
  check('F5 سه render پیاپی روی خانه ⇒ صفر fetch', fetchCount === 0, 'fetchها = ' + fetchCount);

  /* F6: visual timeout must not unlock an operation that is still pending. */
  win.eval(`(() => {
    window.__slowCount = 0;
    window.__slowFinish = null;
    window.__guardCallback = null;
    window.__originalSetTimeout = window.setTimeout;
    window.setTimeout = function (fn, ms, ...args) {
      if (ms === 15000) window.__guardCallback = fn;
      return window.__originalSetTimeout(fn, ms, ...args);
    };
    window.SCHED_ACTIONS['fe01-slow'] = function () {
      window.__slowCount += 1;
      return new Promise(resolve => { window.__slowFinish = resolve; });
    };
    const b = document.createElement('button');
    b.id = 'fe01-slow-btn'; b.setAttribute('data-act', 'fe01-slow');
    b.textContent = 'ثبت آهسته'; document.body.appendChild(b);
  })()`);
  const slow = win.document.getElementById('fe01-slow-btn');
  slow.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  assert.ok(win.__guardCallback, 'visual guard was scheduled');
  win.__guardCallback();
  await sleep(650);  // let the existing minimum-visibility timer expire
  slow.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  check('F6 pending after visual timeout remains locked', slow.disabled && win.__slowCount === 1,
    'disabled=' + slow.disabled + ' executions=' + win.__slowCount);
  win.__slowFinish();
  await sleep(650);
  check('F6 settled operation unlocks', !slow.disabled, 'disabled=' + slow.disabled);
  // A rejected slow operation must release the lock too, allowing a retry.
  win.eval(`window.__slowReject = null; window.__guardCallback = null;
    window.SCHED_ACTIONS['fe01-slow'] = function () {
      window.__slowCount += 1;
      return new Promise((resolve, reject) => { window.__slowReject = reject; });
    };`);
  slow.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  assert.ok(win.__guardCallback, 'second visual guard was scheduled');
  win.__guardCallback();
  win.__slowReject(new Error('synthetic network failure'));
  await sleep(650);
  check('F7 slow failure releases lock for retry', !slow.disabled && win.__slowCount === 2,
    'disabled=' + slow.disabled + ' executions=' + win.__slowCount);
  win.setTimeout = win.__originalSetTimeout;

  console.log(failed ? `FE01-FRONTEND-FAIL failures=${failed}` : `FE01-FRONTEND-OK checks=${passed}`);
  childExited = true; child.kill('SIGTERM');
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch(e => {
  console.error('FE01-FRONTEND-FAIL fatal — ' + String((e && e.stack) || e).slice(0, 600));
  try { child && child.kill('SIGTERM'); } catch (x) { /* noop */ }
  process.exit(1);
});
