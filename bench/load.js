/* میکروبنچ واقعی: ورود پلکانی (سقف نرخ محصول) + جاروب هم‌زمانی برای rev/pull/submit
   خروجی: out/micro.json — صدک‌ها، RPS پایدار، بایت پاسخ، و CPU سرور در هر جاروب. */
'use strict';
const BASE = process.env.BASE || 'http://127.0.0.1:8100';
const SERVER_PID = Number(process.env.SERVER_PID || 0);
const fs = require('fs');
const pad = (x, l) => String(x).padStart(l, '0');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

function cpuMs() {
  if (!SERVER_PID) return null;
  try {
    const st = fs.readFileSync(`/proc/${SERVER_PID}/stat`, 'utf8').split(')')[1].trim().split(' ');
    return (Number(st[11]) + Number(st[12])) * 10; /* utime+stime در میلی‌ثانیه */
  } catch (e) { return null; }
}

async function api(p, { method = 'GET', body, token } = {}) {
  const h = { accept: 'application/json' };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = 'Bearer ' + token;
  const s = performance.now();
  const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { ms: performance.now() - s, status: r.status, bytes: buf.length };
}

async function sweep(name, fn, C, secs) {
  const lat = []; let ok = 0, bad = 0, bytes = 0;
  const t0 = Date.now();
  const c0 = cpuMs();
  const workers = Array.from({ length: C }, async () => {
    while (Date.now() - t0 < secs * 1000) {
      try { const r = await fn(); lat.push(r.ms); if (r.status === 200) { ok++; bytes = r.bytes; } else bad++; }
      catch (e) { bad++; }
    }
  });
  await Promise.all(workers);
  const dt = (Date.now() - t0) / 1000;
  const c1 = cpuMs();
  const rec = { name, C, secs: dt, rps: +(ok / dt).toFixed(1), p50: +pct(lat, .5).toFixed(1), p95: +pct(lat, .95).toFixed(1), p99: +pct(lat, .99).toFixed(1), ok, bad, bytes, cpu_pct: c0 !== null && c1 !== null ? +(((c1 - c0) / 1000) / dt * 100).toFixed(1) : null };
  console.log(JSON.stringify(rec));
  return rec;
}

async function loginJson(u) {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: u.phone, password: u.password, device: { name: 'bench', platform: 'sim' } }),
  });
  const j = await r.json();
  if (!j.ok || !j.session || !j.session.token) throw new Error('login_failed:' + JSON.stringify(j).slice(0, 120));
  return { token: j.session.token, role: u.role };
}

(async () => {
  /* ورود پلکانی: سقف محصول ۲۴۰ ورود در دقیقه بر آی‌پی */
  const users = [];
  for (let i = 1; i <= 300; i++) users.push({ phone: '09121' + pad(i, 6), password: '1' + pad(i, 9), role: 'student' });
  for (let i = 1; i <= 100; i++) users.push({ phone: '09122' + pad(i, 6), password: '2' + pad(i, 9), role: 'parent' });
  const sessions = [];
  for (let i = 0; i < users.length; i += 190) {
    const chunk = users.slice(i, i + 190);
    const rs = await Promise.all(chunk.map(loginJson));
    sessions.push(...rs);
    if (i + 190 < users.length) await sleep(61_000);
  }
  fs.writeFileSync('/home/user/sim/out/sessions.json', JSON.stringify(sessions.map(s => s.token)));
  console.log('sessions=' + sessions.length);

  const tok = (i) => sessions[i % sessions.length].token;
  const results = [];
  /* جاروب‌ها: rev (سبک/حافظه)، pull (خواندنی DB)، submit (نوشتنی DB) */
  for (const C of [100, 300, 600]) results.push(await sweep('rev@' + C, () => api('/api/live/rev', { token: tok(C + 1) }), C, 12));
  for (const C of [50, 150, 300]) results.push(await sweep('pull@' + C, () => api('/api/v1/pull?since=0', { token: tok(C + 2) }), C, 12));
  let opN = 0;
  for (const C of [50, 150, 300]) results.push(await sweep('submit@' + C, () => api('/api/outbox/submit', { method: 'POST', token: tok(C + 3), body: { ops: [{ collection: 'attendance', op: 'insert', record: { school_id: 1, kind: 'present', at: new Date().toISOString(), note: 'sim-' + (++opN) } }] } }), C, 12));
  fs.writeFileSync('/home/user/sim/out/micro.json', JSON.stringify(results, null, 1));
  console.log('micro.json written');
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
