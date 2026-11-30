'use strict';
/* ردیف ۲۲۰ — تغییر رمزِ اجباریِ اولین ورود پشت دیوار اشتراک گیر نمی‌کند.
   بازتولید زنده (۳۰/۱۱): ولی‌ای با اشتراکِ لغوشده وارد شد، برنامه او را به صفحهٔ
   «رمز عبور تازه بگذارید» برد، و هر تلاش POST /api/auth/password ⇒ 402
   subscription_required می‌گرفت که در برنامه «انجام نشد» می‌شد — نه راه جلو، نه توضیح.
   قرارداد: تغییر رمزِ خودِ کاربر (مثل خروج) مدیریتِ حسابِ خویش است و از گیتِ اشتراک
   معاف است؛ بقیهٔ امکاناتِ اشتراکی همچنان 402 می‌گیرند.
   اجرا: node --experimental-sqlite tests/pw-gate-220.js */
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok — ' + m); } else { fail++; console.log('  FAIL — ' + m); } };

function req(method, port, p, body, token) {
  return new Promise((res) => {
    const data = body ? JSON.stringify(body) : null;
    const h = { 'content-type': 'application/json' };
    if (data) h['content-length'] = Buffer.byteLength(data);
    if (token) h.authorization = 'Bearer ' + token;
    const r = http.request({ method, host: '127.0.0.1', port, path: p, headers: h }, (rs) => {
      let t = ''; rs.setEncoding('utf8'); rs.on('data', (c) => { t += c; });
      rs.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) { } res({ status: rs.statusCode, json: j, body: t }); });
    });
    r.on('error', (e) => res({ status: 0, json: null, body: String(e.message) }));
    r.setTimeout(15000, () => r.destroy(new Error('timeout')));
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  console.log('PW-220: تغییر رمز اجباری × دیوار اشتراک');
  const port = 18791;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw220-'));
  const env = Object.assign({}, process.env, {
    PORT: String(port), HOST: '127.0.0.1', PAYESH_DATA: dir, PAYESH_LOG: '0', PAYESH_AUTO_BACKUP: '0', PAYESH_UPDATE_AUTO: '0',
    PAYESH_LIVE_MS: '0', PAYESH_OUTBOX_AUTO: '0', PAYESH_CLOUD_AUTO: '0', PAYESH_MIRROR: '0', PAYESH_HEADLESS: '1',
  });
  const child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', c => { log += c; }); child.stderr.on('data', c => { log += c; });
  try {
    let up = false;
    for (let i = 0; i < 200 && !up; i++) { up = (await req('GET', port, '/api/health')).status === 200; if (!up) await new Promise(r => setTimeout(r, 100)); }
    assert.ok(up, 'server up\n' + log);

    const setup = await req('POST', port, '/api/setup', { school_name: 'مدرسه تست', manager_name: 'مدیر تست', phone: '09120000001', password: 'Mgr-Pass-1' });
    ok(setup.status === 200, 'PW-01: راه‌اندازی اول مدیر');

    /* ولیِ مدرسه با رمز اولیه = کد ملی، مستقیم در دیتابیس (مثل ساخت گروهی کاربران) */
    const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
    const { pbkdf2Hash } = require(path.join(ROOT, 'server', 'util.js'));
    const st = openStore(path.join(dir, 'payesh.sqlite'));
    st.close();
    // سرور در حال اجراست؛ برای درج، از خود API مدیر استفاده نمی‌شود چون مسیر ساخت کاربر جمعی است —
    // پس سرور را نگه می‌داریم و کاربر را با یک اتصال دوم درج می‌کنیم (sqlite WAL).
    const st2 = openStore(path.join(dir, 'payesh.sqlite'));
    const parent = st2.insert('users', { name: 'ولی تست', role: 'parent', national_id: '1234567890', phone: '09120000002', username: '09120000002', password_hash: pbkdf2Hash('1234567890'), phone_hash: pbkdf2Hash('1234567890'), active: true });
    /* گیت اشتراک: مدرسه گره‌خورده، ولی «required» با قیمت، و اشتراک این ولی لغوشده */
    st2.setMeta('schools:registry', { rev: 1, plain: { v: 1, schools: [{ id: 's-pw220', name: 'مدرسه تست', active: true }], settings: { paywall_enabled: true, roles: { parent: 'required' }, trial_enabled: true, trial_days: 21 } } });
    st2.setMeta('schools:bound', { school_id: 's-pw220', username: '09120000001' });
    st2.setMeta('sub:state', { users: { [String(parent.id)]: { status: 'cancelled', plan: 'trial', start: new Date(Date.now() - 86400_000).toISOString(), end: new Date(Date.now() + 86400_000).toISOString(), trial_used: true, role: 'parent' } }, payments: [] });
    st2.close();

    const login = await req('POST', port, '/api/auth/login', { phone: '09120000002', password: '1234567890', platform: 'android' });
    ok(login.status === 200 && login.json && login.json.session, 'PW-02: ورود ولی با رمز اولیه (کد ملی) — status=' + login.status);
    const token = login.json && login.json.session && login.json.session.token;

    /* امکان اشتراکی هنوز بسته است (نباید با این اصلاح باز شده باشد) */
    const blocked = await req('GET', port, '/api/admin/users/credentials', null, token);
    ok(blocked.status === 402 && blocked.json && blocked.json.error === 'subscription_required', 'PW-03: امکان اشتراکی برای بی‌اشتراک همچنان 402 است — status=' + blocked.status);

    /* قلب ردیف: تغییر رمز اجباری باید رد شود */
    const ch = await req('POST', port, '/api/auth/password', { current: '1234567890', next: 'New-Pass-42' }, token);
    ok(ch.status === 200 && ch.json && ch.json.ok === true, 'PW-04: تغییر رمز اجباری با وجود اشتراک لغوشده انجام می‌شود — status=' + ch.status + ' ' + String(ch.body).slice(0, 80));

    const relogin = await req('POST', port, '/api/auth/login', { phone: '09120000002', password: 'New-Pass-42', platform: 'android' });
    ok(relogin.status === 200, 'PW-05: ورود با رمز تازه — status=' + relogin.status);
    const oldLogin = await req('POST', port, '/api/auth/login', { phone: '09120000002', password: '1234567890', platform: 'android' });
    ok(oldLogin.status === 401, 'PW-06: رمز قبلی دیگر کار نمی‌کند — status=' + oldLogin.status);
  } finally {
    child.kill('SIGKILL');
    await new Promise(r => setTimeout(r, 500));
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* پوشهٔ موقت روی ویندوز گاهی قفل می‌ماند */ }
  }
  console.log(`PW-220 done: pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
