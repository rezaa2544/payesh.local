// ردیف/FE-01 — بخش دوم، بند ۹: کارایی قابل‌اندازه‌گیری (اعداد خام، نه ادعا)
//
//   M1  شمار روشن fetchها در کل بالاآمدن برنامه و سپس در ۱۰ رویداد input جستجو
//       (جستجو کاملاً محلی است ⇒ باید صفر باشد)
//   M2  زمان پاسخ «/api/health» — کمینه/میانگین/بیشینه روی ۲۰ درخواست واقعی
//   M3  زمان ۵ رندر پیاپی صفحه (drop/jank پروکسی، میلی‌ثانیه خام)
//   M4  سقف سلامتِ بالاآمدن: کل fetchهای boot زیر سقف منطقی گرفته می‌شود
//       (نباید با تغییر آتی باد کند؛ آستانه‌ها سخاوتمند و غیرفلاکی‌اند)
//
// اعداد در یک خط FE01-METRICS چاپ می‌شوند تا شواهد قابل بازبینی باشند.
// خط آخر: FE01-METRICS-OK | FE01-METRICS-FAIL failures=N
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-fe01m-'));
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

let failed = 0;
function check(name, cond, detail) {
  if (cond) console.log('ok   ' + name);
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  PORT = await freePort();
  BASE = 'http://127.0.0.1:' + PORT;
  child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'],
    { cwd: ROOT, env: Object.assign({}, env, { PORT: String(PORT), HOST: '127.0.0.1' }), stdio: 'ignore' });
  child.on('exit', c => { if (!childExited) console.error('سرور بسته شد: ' + c); });
  for (let i = 0; i < 60; i++) { try { const h = await api('/api/health'); if (h.ok) break; } catch (e) { /* wait */ } await sleep(150); }

  /* ── M2: زمان پاسخ health — ۲۰ درخواست واقعی روی سرور بالاآمده ── */
  const samples = [];
  for (let i = 0; i < 20; i++) {
    const t0 = process.hrtime.bigint();
    const r = await fetch(BASE + '/api/health');
    await r.json();
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const hMin = Math.min(...samples), hAvg = samples.reduce((a, b) => a + b, 0) / samples.length, hMax = Math.max(...samples);

  const mgr = await api('/api/auth/pair', { method: 'POST', body: { code } });
  assert.ok(mgr.session, 'ورود مدیر');

  const html = read('client/index.html');
  let bootFetches = 0, searchFetches = 0, phase = 'boot';
  const dom = new JSDOM(html, {
    url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true,
    beforeParse(win) {
      win.__searchUrls = [];
      win.fetch = (u, o) => {
        const s = String(u);
        if (phase === 'boot') bootFetches++;
        else { searchFetches++; win.__searchUrls.push(s); }
        return fetch(new URL(s, BASE), o);
      };
      win.indexedDB = undefined;
      win.scrollTo = () => {};
      win.addEventListener('error', ev => console.error('jsdom error:', ev.message));
    },
  });
  const win = dom.window;
  win.localStorage.setItem('payesh.session', mgr.session.token);
  win.localStorage.setItem('payesh.device', mgr.device_token);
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
  await sleep(800);

  /* ── M3: زمان ۵ رندر پیاپی ── */
  const render5ms = win.eval(`(() => { const t0 = performance.now(); for (var i = 0; i < 5; i++) render(); return performance.now() - t0; })()`);

  /* ── M1: ۱۰ رویداد input روی جستجو ⇒ صفر fetch ── */
  phase = 'search';
  searchFetches = 0;
  await win.eval(`(() => {
    var box = document.createElement('input');
    box.setAttribute('data-search', 'q');
    box.value = '';
    document.body.appendChild(box);
    for (var i = 1; i <= 10; i++) { box.value = 'دانش ' + i; box.dispatchEvent(new window.Event('input', { bubbles: true })); }
  })()`);
  await sleep(500);

  const searchUrls = win.__searchUrls || [];
  const liveish = searchUrls.filter(u => /\/api\/(v1\/events|live\/|v1\/pull|outbox\/|changes|sync)/.test(u));
  const nonLive = searchUrls.filter(u => !/\/api\/(v1\/events|live\/|v1\/pull|outbox\/|changes|sync)/.test(u));
  console.log(`FE01-METRICS requests_boot=${bootFetches} requests_search10=${searchFetches} search_nonlive=${nonLive.length} urls=[${searchUrls.join(' | ')}] health_min_ms=${hMin.toFixed(1)} health_avg_ms=${hAvg.toFixed(1)} health_max_ms=${hMax.toFixed(1)} render5_ms=${Number(render5ms).toFixed(1)}`);
  check('M1 جستجو: ۱۰ رویداد input ⇒ صفر درخواست غیرزنده (دادهٔ محلی؛ کانال زندهٔ ۱ ثانیه‌ای مستثناست)', nonLive.length === 0, 'nonLive=' + nonLive.join(','));
  check('M2 زمان پاسخ میانگین /api/health زیر ۳ ثانیه (خام لاگ شد)', hAvg < 3000, 'avg=' + hAvg.toFixed(1) + 'ms');
  check('M3 پنج رندر پیاپی زیر ۲ ثانیه (خام لاگ شد)', Number(render5ms) < 2000, 'render5=' + render5ms);
  check('M4 بالاآمدن برنامه با سقف منطقی درخواست‌ها (≤ ۶۰)، مقدار خام لاگ شد', bootFetches <= 60, 'bootFetches=' + bootFetches);

  console.log(failed ? `FE01-METRICS-FAIL failures=${failed}` : 'FE01-METRICS-OK');
  childExited = true; child.kill('SIGTERM');
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch(e => {
  console.error('FE01-METRICS-FAIL fatal — ' + String((e && e.stack) || e).slice(0, 600));
  try { child && child.kill('SIGTERM'); } catch (x) { /* noop */ }
  process.exit(1);
});
